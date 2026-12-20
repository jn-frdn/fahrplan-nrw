import AxeBuilder from '@axe-core/playwright';
import { blockTiles, expect, fixture, mockEfa, pinClock, test, type Page } from './helpers';

// Connection detail on Sun 20 Dec 2026, 08:55 in Berlin (UTC+1). Links carry the trip's own
// planned departure ("leave at"), as the result cards build them, so one trip request finds it.
// Tiles are blocked: the map must cope without them.
const NOW = '2026-12-20T07:55:00Z';

const HBF = { id: 'de:05711:5500', name: 'Bielefeld Hbf', lat: '52.029', lon: '8.533' };
const PB = { id: 'de:05774:7000', name: 'Paderborn Hbf', lat: '51.713', lon: '8.743' };
const JAHN = { id: 'de:05711:5272', name: 'Jahnplatz', lat: '52.022', lon: '8.534' };

// Journey keys (trips.ts journeyKey: planned departure in UTC, then each ride's line@origin).
const RB74_0943 = '2026-12-20T08:43:00.000Z|RB74@Bielefeld Hbf';
const RB74_1043 = '2026-12-20T09:43:00.000Z|RB74@Bielefeld Hbf';
const RB84_0949 = '2026-12-20T08:49:00.000Z|RE82@Bielefeld Hbf>RB84@Altenbeken';
const RB85_0949 = '2026-12-20T08:49:00.000Z|RE82@Bielefeld Hbf>RB85@Altenbeken';
const WALK_0900 = '2026-12-20T08:00:00.000Z|~Bielefeld, Hauptbahnhof>Bielefeld, Jahnplatz/470';

type End = typeof HBF;

function query(key: string, t: string, to: End = PB): URLSearchParams {
	return new URLSearchParams({
		f: HBF.id,
		fn: HBF.name,
		fla: HBF.lat,
		flo: HBF.lon,
		fk: 'stop',
		to: to.id,
		ton: to.name,
		tola: to.lat,
		tolo: to.lon,
		tok: 'stop',
		t,
		m: 'dep',
		k: key
	});
}

/** A connection link like connectionHash builds it (url.ts keys). */
const connectionUrl = (key: string, t: string, to: End = PB) =>
	`/#/connection?${query(key, t, to)}`;

// ---- synthetic answers built from the fixture ---------------------------------------------------

type RawStop = Record<string, unknown>;
type RawLeg = Record<string, unknown> & { origin: RawStop; destination: RawStop };
type Raw = Record<string, unknown> & { journeys: { legs: RawLeg[] }[] };

const plus = (iso: string, min: number) =>
	new Date(new Date(iso).getTime() + min * 60_000).toISOString().replace('.000Z', 'Z');

// Raw journeys of the dep fixture: [0] 08:49 (before 09:00), [1] RB74 09:43, [2] RE82 + RB84
// 09:49, [3] RE82 + RB85 09:49, [4] RB74 10:43 (Berlin times).
const dep = (): Raw => structuredClone(fixture('trip-hbf-paderborn-dep')) as Raw;

/** The RB74 at 09:43 running 5 minutes late. */
function delayedDep(): Raw {
	const d = dep();
	const leg = d.journeys[1].legs[0];
	leg.origin.departureTimeEstimated = plus(leg.origin.departureTimePlanned as string, 5);
	leg.destination.arrivalTimeEstimated = plus(leg.destination.arrivalTimePlanned as string, 5);
	return d;
}

/** The RE82 of [3] reaches Altenbeken 7 minutes late, after the RB85 has left; [4] has a note. */
function eventfulDep(): Raw {
	const d = dep();
	const tight = d.journeys[3].legs[0];
	tight.destination.arrivalTimeEstimated = plus(tight.destination.arrivalTimePlanned as string, 7);
	const noted = d.journeys[4].legs[0];
	noted.infos = [
		{
			id: 'note-1',
			infoLinks: [
				{
					urlText: 'Bauarbeiten',
					url: 'https://www.westfalenfahrplan.de/info',
					content:
						'<p>Ersatzverkehr <img src="https://evil.test/x.png" onerror="window.__xss=1"></p>' +
						'<script>window.__xss=2</script><a href="javascript:window.__xss=3">mehr</a>'
				}
			]
		}
	];
	noted.destination.arrivalTimePlanned = '2026-12-20T23:10:00Z';
	noted.destination.arrivalTimeEstimated = '2026-12-20T23:10:00Z';
	return d;
}

/** [2] with a "stay on board" leg between the RE82 and the RB84 (the train continues as it). */
function stayDep(): Raw {
	const d = dep();
	const [re82, rb84] = d.journeys[2].legs;
	const stay: RawLeg = {
		origin: { ...re82.destination, departureTimePlanned: re82.destination.arrivalTimePlanned },
		destination: { ...rb84.origin, arrivalTimePlanned: rb84.origin.departureTimePlanned },
		transportation: { product: { class: 97, name: 'nicht umsteigen' } }
	};
	d.journeys[2].legs = [re82, stay, rb84];
	return d;
}

// ---- helpers ----------------------------------------------------------------------------------

const pageErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
	const errors: string[] = [];
	pageErrors.set(page, errors);
	page.on('pageerror', (e) => errors.push(e.message));
	await pinClock(page, NOW);
	await blockTiles(page);
});

test.afterEach(({ page }) => {
	expect(pageErrors.get(page), 'uncaught errors in the page').toEqual([]);
});

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `⁨${s}⁩`;
const steps = (page: Page) => page.getByRole('list', { name: 'Steps' });
const rides = (page: Page) => steps(page).locator('> li.ride');

async function seriousA11yProblems(page: Page): Promise<string[]> {
	const { violations } = await new AxeBuilder({ page }).analyze();
	return violations
		.filter((v) => v.impact === 'serious' || v.impact === 'critical')
		.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
}

function tripRequests(page: Page): URLSearchParams[] {
	const seen: URLSearchParams[] = [];
	page.on('request', (r) => {
		if (r.url().includes('XML_TRIP_REQUEST2')) seen.push(new URL(r.url()).searchParams);
	});
	return seen;
}

/** Scripts and styles that belong to MapLibre (the lazy map chunk, its worker or its CSS). */
function mapLibreLoads(page: Page): string[] {
	const hits: string[] = [];
	page.on('response', async (r) => {
		const url = r.url();
		if (/maplibre/i.test(url)) hits.push(url);
		else if (/\.m?js(\?|$)/.test(url)) {
			const body = await r.text().catch(() => '');
			if (body.includes('maplibregl-canvas')) hits.push(url);
		}
	});
	return hits;
}

// ---- tests ------------------------------------------------------------------------------------

test('a ride shows line, direction, platforms, times and the stops passed', async ({ page }) => {
	const asked = tripRequests(page);
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));

	await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(
		`From ${iso('Bielefeld Hbf')} to ${iso('Paderborn Hbf')}`
	);
	await expect(page.getByText('Departs 09:43, arrives 10:37, 54 minutes, direct')).toBeAttached();
	await expect(rides(page)).toHaveCount(1);
	const ride = rides(page).first();
	await expect(ride.locator('.line-badge bdi')).toHaveText('RB74');
	await expect(ride).toContainText(`towards ${iso('Paderborn Hbf')}`);
	await expect(ride.getByText(`Departs 09:43, ${iso('Bielefeld Hbf')}`)).toBeAttached();
	await expect(ride.getByText(`Arrives 10:37, ${iso('Paderborn Hbf')}`)).toBeAttached();
	await expect(ride.getByText('Pl. 8')).toBeVisible();
	await expect(ride.getByText('Pl. 5')).toBeVisible();
	await expect(ride.locator('.delay')).toHaveText(['on time', 'on time']);

	// One request, "leave at" the trip's own departure.
	expect(asked).toHaveLength(1);
	expect(asked[0].get('itdTime')).toBe('0943');
	expect(asked[0].get('itdTripDateTimeDepArr')).toBe('dep');

	const toggle = ride.locator('button[aria-controls]');
	await expect(toggle).toHaveAccessibleName('Show 11 stops');
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await expect(ride.getByText('Bielefeld-Brackwede')).toBeHidden();
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-expanded', 'true');
	await expect(toggle).toHaveText('Hide stops');
	const passed = ride.locator('.passed > li');
	await expect(passed).toHaveCount(11);
	await expect(passed.first()).toContainText('09:48');
	await expect(passed.first()).toContainText('Bielefeld-Brackwede');
	await expect(passed.last()).toContainText('Paderborn-Kasseler Tor');

	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('live times replace planned ones, with the delay', async ({ page }) => {
	await mockEfa(page, { trip: () => delayedDep() });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	const ride = rides(page).first();
	await expect(ride.locator('s')).toHaveText(['09:43', '10:37']);
	await expect(ride).toContainText('09:48');
	await expect(ride).toContainText('10:42');
	await expect(ride.locator('.delay').first()).toHaveText(`${LRI}+5${PDI}`);
	await expect(ride.getByRole('img', { name: '5 minutes late' })).toHaveCount(2);
	await expect(ride.getByText(`Departs 09:48, ${iso('Bielefeld Hbf')}`)).toBeAttached();
});

test('a change shows the time to change, or that it is now too tight', async ({ page }) => {
	await mockEfa(page, { trip: () => eventfulDep() });
	await page.goto(connectionUrl(RB84_0949, '2026-12-20T09:49'));
	await expect(rides(page)).toHaveCount(2);
	await expect(rides(page).nth(0).locator('.line-badge bdi')).toHaveText('RE82');
	await expect(rides(page).nth(1).locator('.line-badge bdi')).toHaveText('RB84');
	await expect(steps(page).getByText('4 minutes to change')).toBeVisible();
	await expect(steps(page).getByText(/Tight change/)).toHaveCount(0);

	await page.goto(connectionUrl(RB85_0949, '2026-12-20T09:49'));
	await expect(rides(page).nth(1).locator('.line-badge bdi')).toHaveText('RB85');
	await expect(
		steps(page).getByText('Tight change: you might miss this connection.')
	).toBeVisible();
	await expect(steps(page).getByText(/minutes to change/)).toHaveCount(0);
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('a cancelled ride says so instead of a time to change', async ({ page }) => {
	await mockEfa(page, {
		trip: () => {
			const d = dep();
			d.journeys[2].legs[0].isCancelled = true;
			return d;
		}
	});
	await page.goto(connectionUrl(RB84_0949, '2026-12-20T09:49'));
	await expect(rides(page).nth(0).locator('.delay')).toHaveText(['Cancelled', 'Cancelled']);
	await expect(
		steps(page).getByText('This ride is cancelled. Look for another connection.')
	).toBeVisible();
	await expect(steps(page).getByText(/minutes to change|Tight change/)).toHaveCount(0);
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('a stay-on-board point says what the train continues as', async ({ page }) => {
	await mockEfa(page, { trip: () => stayDep() });
	await page.goto(connectionUrl(RB84_0949, '2026-12-20T09:49'));
	const stay = steps(page).locator('> li.stay');
	await expect(stay).toHaveCount(1);
	await expect(stay).toContainText('Stay on board');
	await expect(stay).toContainText(`Continues as ${iso('RB84')} towards ${iso('Paderborn Hbf')}`);
	// Staying on board is not a change.
	await expect(steps(page).getByText(/minutes to change/)).toHaveCount(0);
	await expect(rides(page)).toHaveCount(2);
});

test('notes fold out with sanitised content; a next-day arrival is marked', async ({ page }) => {
	await mockEfa(page, { trip: () => eventfulDep() });
	await page.goto(connectionUrl(RB74_1043, '2026-12-20T10:43'));
	const ride = rides(page).first();
	await expect(ride.locator('.day')).toHaveText(`${LRI}+1${PDI}`);

	const note = ride.locator('details.note');
	await expect(note).toHaveCount(1);
	await expect(note.getByText('Ersatzverkehr')).toBeHidden();
	await note.getByText('Bauarbeiten').click();
	await expect(note.getByText('Ersatzverkehr')).toBeVisible();
	await expect(note.locator('img, script')).toHaveCount(0);
	await expect(note.locator('a[href^="javascript"]')).toHaveCount(0);
	await expect(note.getByRole('link', { name: 'More information' })).toHaveAttribute(
		'href',
		'https://www.westfalenfahrplan.de/info'
	);
	expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('a walk shows minutes and metres', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-jahnplatz' });
	await page.goto(connectionUrl(WALK_0900, '2026-12-20T09:00', JAHN));
	const walk = steps(page).locator('> li.walk');
	await expect(walk).toHaveCount(1);
	await expect(walk).toHaveText('Walk 9 minutes (470 m)');
	await expect(rides(page)).toHaveCount(0);
});

test('"Departures here" opens the stop’s board', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep', dm: 'dm-bielefeld-hbf' });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	const here = rides(page)
		.first()
		.getByRole('link', { name: /^Departures here/ });
	await expect(here).toHaveCount(2);
	await expect(here.first()).toHaveAccessibleName(/^Departures here ?: Bielefeld Hbf$/);
	await here.first().click();
	await expect(page).toHaveURL(/#\/departures\?/);
	await expect(page.getByRole('heading', { level: 1, name: 'Bielefeld Hbf' })).toBeVisible();
	const hash = new URL(page.url()).hash;
	expect(hash.startsWith('#/departures?')).toBe(true);
	const p = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
	expect([p.get('s'), p.get('sn')]).toEqual(['de:05711:5500', 'Bielefeld Hbf']);
});

test('without a share sheet, the link is copied: only #/connection?…', async ({
	page,
	baseURL
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: {
				writeText: (text: string) => {
					(window as { __copied?: string }).__copied = text;
					return Promise.resolve();
				}
			}
		});
	});
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	await page.getByRole('button', { name: 'Copy link' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Link copied' })).toBeVisible();

	const copied = await page.evaluate(() => (window as { __copied?: string }).__copied ?? '');
	const url = new URL(copied);
	expect(url.origin).toBe(new URL(baseURL!).origin);
	expect(url.pathname).toBe('/');
	expect(url.search).toBe('');
	expect(url.hash.startsWith('#/connection?')).toBe(true);
	expect(new URLSearchParams(url.hash.slice(url.hash.indexOf('?') + 1)).toString()).toBe(
		query(RB74_0943, '2026-12-20T09:43').toString()
	);
});

test('with a share sheet, the same link is shared', async ({ page, baseURL }) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'share', {
			configurable: true,
			value: (data: ShareData) => {
				(window as { __shared?: ShareData }).__shared = data;
				return Promise.resolve();
			}
		});
	});
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	await page.getByRole('button', { name: 'Share' }).click();
	await expect
		.poll(() => page.evaluate(() => (window as { __shared?: ShareData }).__shared))
		.toEqual({
			title: `Connection ${iso('Bielefeld Hbf')} → ${iso('Paderborn Hbf')}`,
			url: `${new URL(baseURL!).origin}/#/connection?${query(RB74_0943, '2026-12-20T09:43')}`
		});
});

test('Save trip saves From/To and offers each end as a named place', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	await page.getByRole('button', { name: 'Save trip' }).click();
	const sheet = page.getByRole('dialog', { name: 'Save trip' });
	await expect(sheet.getByRole('status').filter({ hasText: 'Trip saved' })).toBeVisible();

	const from = sheet.getByRole('textbox', { name: 'From' });
	await expect(from).toHaveValue('Bielefeld Hbf');
	await expect(sheet.getByRole('textbox', { name: 'To' })).toHaveValue('Paderborn Hbf');
	await from.fill('  Station  ');
	await sheet.getByRole('button', { name: 'Save place' }).first().click();
	await expect(sheet.getByRole('status').filter({ hasText: 'Place saved' })).toBeVisible();

	const saved = await page.evaluate(
		() =>
			JSON.parse(localStorage.getItem('fahrplan:v1') ?? '{}') as {
				savedTrips?: unknown;
				savedPlaces?: unknown;
			}
	);
	expect(saved.savedTrips).toEqual([
		{
			from: expect.objectContaining({ id: HBF.id, name: HBF.name }),
			to: expect.objectContaining({ id: PB.id, name: PB.name })
		}
	]);
	expect(saved.savedPlaces).toEqual([
		{ label: 'Station', place: expect.objectContaining({ id: HBF.id }) }
	]);
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('a trip from My location stores nothing until the place is named', async ({ page }) => {
	// "My location" (a public coordinate at Bielefeld Hbf): kept only once named and confirmed.
	const here = '8.53300:52.02900:WGS84[dd.ddddd]';
	const q = query(RB74_0943, '2026-12-20T09:43');
	q.set('f', here);
	q.set('fn', 'My location');
	q.set('fla', '52.029');
	q.set('flo', '8.533');
	q.set('fk', 'coord');
	const stored = () => page.evaluate(() => localStorage.getItem('fahrplan:v1') ?? '');
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(`/#/connection?${q}`);
	await page.getByRole('button', { name: 'Save trip' }).click();
	const sheet = page.getByRole('dialog', { name: 'Save trip' });
	const name = sheet.getByRole('textbox', { name: 'Name this place' });
	await expect(name).toHaveValue('');
	await expect(name).toHaveAccessibleDescription(
		'Your location is saved only on this device, under this name.'
	);
	const confirm = sheet.getByRole('button', { name: 'Save trip' });
	await expect(confirm).toBeDisabled();
	expect(await stored()).not.toContain('WGS84');
	// Closing without a name keeps nothing.
	await sheet.getByRole('button', { name: 'Close' }).click();
	await expect(sheet).toBeHidden();
	expect(await stored()).not.toContain('WGS84');

	await page.getByRole('button', { name: 'Save trip' }).click();
	await name.fill('Home');
	await confirm.click();
	await expect(sheet.getByRole('status').filter({ hasText: 'Trip saved' })).toBeVisible();
	const saved = JSON.parse(await stored()) as { savedPlaces: unknown; savedTrips: unknown };
	expect(saved.savedPlaces).toEqual([
		{ label: 'Home', place: expect.objectContaining({ id: here, kind: 'coord' }) }
	]);
	expect(saved.savedTrips).toEqual([
		{ from: expect.objectContaining({ id: here }), to: expect.objectContaining({ id: PB.id }) }
	]);
	// Only the stop end is still offered as a place.
	await expect(sheet.getByRole('textbox')).toHaveCount(1);
	await expect(sheet.getByRole('textbox', { name: 'To' })).toHaveValue('Paderborn Hbf');
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('a full list of places says so', async ({ page }) => {
	await page.addInitScript(() => {
		const place = (i: number) => ({
			label: `P${i}`,
			place: { id: `de:05711:${i}`, name: `Stop ${i}`, lat: 52, lon: 8.5, kind: 'stop' }
		});
		localStorage.setItem(
			'fahrplan:v1',
			JSON.stringify({ v: 1, savedPlaces: Array.from({ length: 30 }, (_, i) => place(i)) })
		);
	});
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	await page.getByRole('button', { name: 'Save trip' }).click();
	const sheet = page.getByRole('dialog', { name: 'Save trip' });
	await sheet.getByRole('button', { name: 'Save place' }).last().click();
	await expect(
		sheet
			.getByRole('status')
			.filter({ hasText: 'This list is full (30 entries). Remove one to add another.' })
	).toBeVisible();
});

test('a connection no longer offered says so and links back', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl('2026-12-20T08:43:00.000Z|RE1@Nowhere', '2026-12-20T09:43'));
	await expect(page.getByText('This connection is no longer in the timetable.')).toBeVisible();
	await page.getByRole('link', { name: 'Back to connections' }).last().click();
	await expect(page.getByRole('list', { name: 'Connections' })).toBeVisible();
	expect(new URL(page.url()).hash).toMatch(/^#\/results\?.*t=2026-12-20T09%3A43/);
});

test('a broken link says so', async ({ page }) => {
	await page.goto('/#/connection?k=x');
	await expect(page.getByText('This link is incomplete or broken.')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Go to Plan' })).toBeVisible();
});

test('a planner failure offers a retry', async ({ page }) => {
	let calls = 0;
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	// Registered last, so asked first: the first trip request fails, later ones reach mockEfa.
	await page.route('**/XML_TRIP_REQUEST2**', (route) =>
		++calls === 1
			? route.fulfill({
					status: 500,
					headers: { 'access-control-allow-origin': '*' },
					body: 'XML_ERROR'
				})
			: route.fallback()
	);
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	await expect(page.getByRole('alert')).toContainText("The journey planner didn't answer");
	await expect(page.getByText(/XML_|500/)).toHaveCount(0);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(rides(page)).toHaveCount(1);
});

test('live times refresh in place every 60 s', async ({ page }) => {
	const asked = tripRequests(page);
	await mockEfa(page, { trip: () => (asked.length > 1 ? delayedDep() : dep()) });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	const ride = rides(page).first();
	await expect(ride.locator('.delay').first()).toHaveText('on time');
	await ride.getByRole('button', { name: 'Show 11 stops' }).click();

	await page.clock.runFor(60_000);
	await expect(ride.locator('.delay').first()).toHaveText(`${LRI}+5${PDI}`);
	expect(asked).toHaveLength(2);
	// Updated in place: the stops list stays open.
	await expect(ride.getByRole('button', { name: 'Hide stops' })).toHaveAttribute(
		'aria-expanded',
		'true'
	);
	await expect(page.getByText('Updated just now')).toBeVisible();
});

test('the map mounts without tiles, has a name and stays out of the tab order', async ({
	page
}) => {
	const loads = mapLibreLoads(page);
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl(RB84_0949, '2026-12-20T09:49'));
	const map = page.getByRole('figure', { name: 'Map of the route' });
	await expect(map).toBeVisible();
	const canvas = map.locator('canvas.maplibregl-canvas');
	await expect(canvas).toBeAttached();
	await expect(canvas).toHaveAttribute('tabindex', '-1');
	await expect(map.getByText("The map couldn't be loaded.")).toBeVisible();
	await expect(map.getByRole('link', { name: '© OpenStreetMap' })).toBeVisible();
	await expect(map.getByRole('link', { name: 'Protomaps' })).toBeVisible();
	expect(loads.length).toBeGreaterThan(0);
	// The timeline works without the map.
	await rides(page)
		.first()
		.getByRole('button', { name: /^Show \d+ stops$/ })
		.click();
	await expect(rides(page).first().locator('.passed > li').first()).toBeVisible();
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('Plan and Results never load MapLibre', async ({ page }) => {
	const loads = mapLibreLoads(page);
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await page.goto(`/#/results?${query(RB74_0943, '2026-12-20T09:00')}`);
	await expect(page.getByRole('list', { name: 'Connections' }).getByRole('link')).toHaveCount(4);
	// Hovering a card may preload the connection screen's code, but never the map itself.
	await page.getByRole('list', { name: 'Connections' }).getByRole('link').first().hover();
	await page.waitForTimeout(300);
	expect(loads).toEqual([]);
});

test('a result card opens its connection', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(`/#/results?${query(RB74_0943, '2026-12-20T09:00')}`);
	await page
		.getByRole('list', { name: 'Connections' })
		.getByRole('link', { name: /^Departs 09:49,.*RB85/ })
		.click();
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(rides(page).nth(1).locator('.line-badge bdi')).toHaveText('RB85');
	await expect(steps(page).getByText('4 minutes to change')).toBeVisible();
});

test('Arabic: right to left, Latin digits, map and timeline', async ({ page }) => {
	await page.addInitScript(() =>
		localStorage.setItem('fahrplan:v1', JSON.stringify({ v: 1, locale: 'ar' }))
	);
	await mockEfa(page, { trip: () => delayedDep() });
	await page.goto(connectionUrl(RB74_0943, '2026-12-20T09:43'));
	await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
	const ride = page.locator('ol.timeline > li.ride').first();
	await expect(ride.locator('.line-badge bdi')).toHaveText('RB74');
	await expect(ride).toContainText('09:48');
	await expect(ride.locator('.delay').first()).toHaveText(`${LRI}+5${PDI}`);
	await expect(page.locator('canvas.maplibregl-canvas')).toBeAttached();
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('the map opens full screen and back, above the steps', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl(RB84_0949, '2026-12-20T09:49'));
	const map = page.getByRole('figure', { name: 'Map of the route' });
	const enter = map.getByRole('button', { name: 'Show map full screen' });
	await expect(enter).toBeVisible();
	const [mapBox, stepsBox] = [await map.boundingBox(), await steps(page).boundingBox()];
	expect(mapBox!.y).toBeLessThan(stepsBox!.y);
	expect(mapBox!.height).toBeGreaterThan(mapBox!.width * 0.7); // 4:3, not a strip
	expect((await enter.boundingBox())!.height).toBeGreaterThanOrEqual(44);

	await enter.click();
	const viewport = page.viewportSize()!;
	await expect.poll(async () => (await map.boundingBox())?.height).toBe(viewport.height);
	const leave = map.getByRole('button', { name: 'Leave full screen' });
	await leave.click();
	await expect(enter).toBeVisible();
	await expect.poll(async () => (await map.boundingBox())?.height).toBeLessThan(viewport.height);
});

test('without the Fullscreen API (iPhone Safari) the map fills the window instead', async ({
	page
}) => {
	await page.addInitScript(() => {
		const proto = Element.prototype as unknown as Record<string, unknown>;
		delete proto.requestFullscreen;
		delete proto.webkitRequestFullscreen;
	});
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(connectionUrl(RB84_0949, '2026-12-20T09:49'));
	const map = page.getByRole('figure', { name: 'Map of the route' });
	await map.getByRole('button', { name: 'Show map full screen' }).click();
	const viewport = page.viewportSize()!;
	await expect.poll(async () => (await map.boundingBox())?.height).toBe(viewport.height);
	await expect(map.getByRole('button', { name: 'Leave full screen' })).toBeVisible();
	expect(
		await page.evaluate(() => {
			const r = document.querySelector('figure.map')!.getBoundingClientRect();
			const hit = document.elementFromPoint(r.width / 2, r.height - 60);
			return hit?.closest('figure.map') !== null;
		})
	).toBe(true); // the bottom navigation does not cover it
	await map.getByRole('button', { name: 'Leave full screen' }).click();
	await expect.poll(async () => (await map.boundingBox())?.height).toBeLessThan(viewport.height);
});
