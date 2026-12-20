import AxeBuilder from '@axe-core/playwright';
import { expect, fixture, mockEfa, pinClock, test, type Page } from './helpers';

// The dep fixture was asked for "leave at 09:00" on Sun 20 Dec 2026 (Berlin, UTC+1). The page's
// clock starts at 08:55 that morning, so the search is for today.
const NOW = '2026-12-20T07:55:00Z';
const EFA_TRIP = '**/XML_TRIP_REQUEST2**';

const HBF = { id: 'de:05711:5500', name: 'Bielefeld Hbf', lat: '52.029', lon: '8.533' };
const PB = { id: 'de:05774:7000', name: 'Paderborn Hbf', lat: '51.713', lon: '8.743' };

/** A results hash like tripHash builds it (url.ts keys). */
function resultsUrl(over: Record<string, string> = {}): string {
	const p = new URLSearchParams({
		f: HBF.id,
		fn: HBF.name,
		fla: HBF.lat,
		flo: HBF.lon,
		fk: 'stop',
		to: PB.id,
		ton: PB.name,
		tola: PB.lat,
		tolo: PB.lon,
		tok: 'stop',
		t: '2026-12-20T09:00',
		m: 'dep',
		...over
	});
	return `/#/results?${p}`;
}

// ---- synthetic answers built from the fixture ---------------------------------------------------

type Raw = Record<string, unknown> & { journeys: RawJourney[] };
type RawStop = Record<string, unknown>;
type RawLeg = Record<string, unknown> & { origin: RawStop; destination: RawStop };
type RawJourney = { legs: RawLeg[] } & Record<string, unknown>;

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const plus = (iso: string, min: number) =>
	new Date(new Date(iso).getTime() + min * 60_000).toISOString().replace('.000Z', 'Z');

/** A deep copy with every UTC time moved by `min` minutes. */
function shifted<T>(value: T, min: number): T {
	if (typeof value === 'string') return (ISO.test(value) ? plus(value, min) : value) as T;
	if (Array.isArray(value)) return value.map((v: unknown) => shifted(v, min)) as T;
	if (value && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shifted(v, min)])) as T;
	}
	return value;
}

const dep = (): Raw => structuredClone(fixture('trip-hbf-paderborn-dep')) as Raw;
// Raw journeys of the dep fixture: [0] 08:49 (before 09:00: dropped), [1] RB74 09:43,
// [2] RE82 + RB84 09:49, [3] RE82 + RB85 09:49, [4] RB74 10:43 (Berlin times).

/** The dep fixture with the RB74 at 09:43 running 5 minutes late. */
function delayedDep(): Raw {
	const d = dep();
	const leg = d.journeys[1].legs[0];
	leg.origin.departureTimeEstimated = plus(leg.origin.departureTimePlanned as string, 5);
	leg.destination.arrivalTimeEstimated = plus(leg.destination.arrivalTimePlanned as string, 5);
	return d;
}

/** Delayed, cancelled, a tight change, and notes plus a next-day arrival. */
function eventfulDep(): Raw {
	const d = delayedDep();
	d.journeys[2].legs[0].isCancelled = true;
	// The RE82 now reaches Altenbeken at 09:55 UTC, after the RB85 has left (09:52 UTC).
	const tight = d.journeys[3].legs[0];
	tight.destination.arrivalTimeEstimated = plus(tight.destination.arrivalTimePlanned as string, 7);
	const late = d.journeys[4].legs[0];
	late.infos = [
		{
			id: 'note-1',
			infoLinks: [{ urlText: 'Bauarbeiten', content: '<p>Ersatzverkehr</p>' }]
		}
	];
	late.destination.arrivalTimePlanned = '2026-12-20T23:10:00Z';
	late.destination.arrivalTimeEstimated = '2026-12-20T23:10:00Z';
	return d;
}

/** Later page asked from 10:43: the 10:43 trip again, then two new ones two hours on. */
function laterPage(): Raw {
	const d = dep();
	return {
		...d,
		journeys: [d.journeys[4], shifted(d.journeys[1], 120), shifted(d.journeys[2], 120)]
	};
}

// ---- helpers ----------------------------------------------------------------------------------

const pageErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
	const errors: string[] = [];
	pageErrors.set(page, errors);
	page.on('pageerror', (e) => errors.push(e.message));
	await pinClock(page, NOW);
});

test.afterEach(({ page }) => {
	expect(pageErrors.get(page), 'uncaught errors in the page').toEqual([]);
});

const list = (page: Page) => page.getByRole('list', { name: 'Connections' });
const cards = (page: Page) => list(page).getByRole('link');
const LRI = '\u2066';
const PDI = '\u2069';
/** Data inside a translated sentence sits in first-strong isolates (format.ts isolate). */
const iso = (s: string) => `\u2068${s}\u2069`;

async function seriousA11yProblems(page: Page): Promise<string[]> {
	const { violations } = await new AxeBuilder({ page }).analyze();
	return violations
		.filter((v) => v.impact === 'serious' || v.impact === 'critical')
		.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
}

/** Count trip requests and remember their query. */
function tripRequests(page: Page): URLSearchParams[] {
	const seen: URLSearchParams[] = [];
	page.on('request', (r) => {
		if (r.url().includes('XML_TRIP_REQUEST2')) seen.push(new URL(r.url()).searchParams);
	});
	return seen;
}

/** maxChanges in the options stored on the device (null: none stored, or "any"). */
const storedMaxChanges = (page: Page): Promise<number | null> =>
	page.evaluate(() => {
		const raw = localStorage.getItem('fahrplan:v1');
		const v = raw ? (JSON.parse(raw) as { options?: { maxChanges?: number | null } }) : {};
		return v.options?.maxChanges ?? null;
	});

/** The dep fixture's RB74 (09:43) moved by `min` minutes, `count` times: one trip per step. */
function rb74Every(min: number, count: number): RawJourney[] {
	const j = dep().journeys[1];
	return Array.from({ length: count }, (_, i) => shifted(j, i * min));
}

async function setVisible(page: Page, visible: boolean): Promise<void> {
	await page.evaluate((v) => {
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => (v ? 'visible' : 'hidden')
		});
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => !v });
		document.dispatchEvent(new Event('visibilitychange'));
	}, visible);
}

// ---- tests ------------------------------------------------------------------------------------

test('cards show times, duration, changes, lines and the first platform', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(resultsUrl());

	const heading = page.getByRole('heading', { level: 1 });
	await expect(heading).toHaveAccessibleName(
		'From \u2068Bielefeld Hbf\u2069 to \u2068Paderborn Hbf\u2069'
	);
	await expect(heading).toContainText('Bielefeld Hbf');
	await expect(heading).toContainText('Paderborn Hbf');
	await expect(page.getByText('Leave at 09:00')).toBeVisible();
	await expect(page.getByText('Updated just now')).toBeVisible();
	await expect(page.getByText('Active options')).toHaveCount(0);

	await expect(cards(page)).toHaveCount(4);
	const first = cards(page).nth(0);
	for (const text of ['09:43', '10:37', '54 min', 'direct', 'RB74', 'Pl. 8']) {
		await expect(first).toContainText(text);
	}
	await expect(first).toHaveAccessibleName(
		`Departs 09:43, arrives 10:37, 54 minutes, direct. Lines: ${iso('RB74')}. Platform ${iso('8')}. On time`
	);
	const href = await first.getAttribute('href');
	expect(href).toMatch(/^#\/connection\?/);
	expect(new URLSearchParams(href!.slice(href!.indexOf('?') + 1)).get('k')).toContain('RB74');

	const second = cards(page).nth(1);
	await expect(second).toContainText('1 change');
	await expect(second).toContainText('Pl. 1');
	await expect(second.locator('.line-badge bdi')).toHaveText(['RE82', 'RB84']);
	await expect(second).toHaveAccessibleName(
		/^Departs 09:49, arrives 11:05, 1 hour 16 minutes, 1 change\. Lines: \u2068RE82\u2069, \u2068RB84\u2069\./
	);
	// The other 09:49 trip changes to the RB85: a separate card, not a duplicate.
	await expect(cards(page).nth(2).locator('.line-badge bdi')).toHaveText(['RE82', 'RB85']);

	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('delayed, cancelled, tight, noted and next-day trips say so', async ({ page }) => {
	await mockEfa(page, { trip: () => eventfulDep() });
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(4);

	const delayed = cards(page).nth(0);
	await expect(delayed.locator('s')).toHaveText(['09:43', '10:37']);
	await expect(delayed).toContainText('09:48');
	await expect(delayed).toContainText('10:42');
	await expect(delayed.locator('.delay')).toHaveText(`${LRI}+5${PDI}`);
	await expect(delayed).toHaveAccessibleName(/^Departs 09:48, arrives 10:42, .*5 minutes late$/);

	const cancelled = cards(page).nth(1);
	await expect(cancelled.locator('.delay')).toHaveText('Cancelled');
	await expect(cancelled.locator('s').first()).toHaveText('09:49');
	await expect(cancelled).toHaveAccessibleName(/\. Cancelled$/);

	const tight = cards(page).nth(2);
	await expect(tight).toContainText('Tight change');
	await expect(tight).toHaveAccessibleName(/Tight change: you might miss this connection$/);

	const noted = cards(page).nth(3);
	await expect(noted.locator('.notes')).toBeVisible();
	await expect(noted).toContainText(`${LRI}+1${PDI}`);
	await expect(noted).toHaveAccessibleName(/1 day later.*Has notes about disruptions/);

	for (const card of [delayed, tight, noted]) await expect(card.locator('.delay')).toHaveCount(1);
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('Later appends without duplicates, Earlier prepends and then runs out', async ({ page }) => {
	const asked = tripRequests(page);
	await mockEfa(page, {
		trip: (url) => {
			const p = url.searchParams;
			if (p.get('itdTripDateTimeDepArr') === 'arr') {
				if (p.get('itdTime') !== '1036') return { journeys: null };
				const d = dep();
				// one trip an hour earlier, plus the first shown one (arrives too late for the bound)
				return { ...d, journeys: [shifted(d.journeys[1], -60), d.journeys[1]] };
			}
			return p.get('itdTime') === '1043' ? laterPage() : dep();
		}
	});
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(4);

	const later = page.getByRole('button', { name: 'Later' });
	await later.click();
	await expect(cards(page)).toHaveCount(6);
	expect(asked.at(-1)!.get('itdTime')).toBe('1043');
	expect(asked.at(-1)!.get('itdTripDateTimeDepArr')).toBe('dep');
	await expect(list(page).getByRole('link', { name: /^Departs 10:43,/ })).toHaveCount(1);
	await expect(cards(page).nth(4)).toHaveAccessibleName(/^Departs 11:43,/);
	await expect(cards(page).nth(5)).toHaveAccessibleName(/^Departs 11:49,/);
	await expect(later).toBeFocused();
	await expect(
		page.getByRole('status').filter({ hasText: '2 more connections shown' })
	).toHaveCount(1);

	const earlier = page.getByRole('button', { name: 'Earlier' });
	await earlier.click();
	await expect(cards(page)).toHaveCount(7);
	await expect(cards(page).nth(0)).toHaveAccessibleName(/^Departs 08:43, arrives 09:37,/);
	await expect(cards(page).nth(1)).toHaveAccessibleName(/^Departs 09:43,/);

	// Nothing before 08:43: three tries, 30 minutes apart, then it says so.
	const before = asked.length;
	await earlier.click();
	await expect(page.getByText('No earlier connections.')).toBeVisible();
	expect(asked.slice(before).map((p) => p.get('itdTime'))).toEqual(['0936', '0906', '0836']);
	await expect(cards(page)).toHaveCount(7);
});

test('options: summary line, and "Search without options" repeats with defaults', async ({
	page
}) => {
	const asked = tripRequests(page);
	await mockEfa(page, {
		trip: (url) => (url.searchParams.has('exclMOT_5') ? { journeys: [] } : dep())
	});
	await page.goto(resultsUrl({ o: 'm111101.c1' }));
	const summary = page.locator('.summary');
	await expect(summary).toContainText('Without buses');
	await expect(summary).toContainText('1 change');
	await expect(page.getByText('No connections with these options.')).toBeVisible();
	expect(await seriousA11yProblems(page)).toEqual([]);

	await page.getByRole('button', { name: 'Search without options' }).click();
	await expect(cards(page)).toHaveCount(4);
	await expect(summary).toHaveCount(0);
	expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).has('o')).toBe(false);
	expect(asked.at(-1)!.has('exclMOT_5')).toBe(false);
	expect(asked.at(-1)!.has('maxChanges')).toBe(false);
});

test('journeys: null says no connections found, without the options button', async ({ page }) => {
	await mockEfa(page, { trip: () => ({ journeys: null }) });
	await page.goto(resultsUrl());
	await expect(page.getByText('No connections found.')).toBeVisible();
	await expect(page.getByText('Try another time or a stop nearby.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Search without options' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Later' })).toHaveCount(0);
});

test('EFA 500 shows a plain error with Retry, never the raw error', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	let fail = true;
	await page.route(EFA_TRIP, (route) =>
		fail
			? route.fulfill({
					status: 500,
					headers: { 'access-control-allow-origin': '*' },
					body: 'Internal Server Error XML_TRIP_REQUEST2'
				})
			: route.fallback()
	);
	await page.goto(resultsUrl());
	const alert = page.getByRole('alert');
	await expect(alert).toContainText("The journey planner didn't answer. Try again.");
	await expect(page.locator('main')).not.toContainText(/HTTP|500|XML_|EfaError/);
	expect(await seriousA11yProblems(page)).toEqual([]);

	fail = false;
	await alert.getByRole('button', { name: 'Try again' }).click();
	await expect(cards(page)).toHaveCount(4);
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('auto-refresh every 60 s only while visible keeps paged cards and focus', async ({ page }) => {
	const asked = tripRequests(page);
	let late = false;
	await mockEfa(page, {
		trip: (url) => {
			const t = url.searchParams.get('itdTime');
			if (t === '0900' || t === '0943') return late ? delayedDep() : dep();
			return laterPage();
		}
	});
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(4);
	await page.getByRole('button', { name: 'Later' }).click();
	await expect(cards(page)).toHaveCount(6);
	await cards(page).nth(1).focus();
	const count = asked.length;

	late = true;
	await setVisible(page, false);
	// The "Updated" line ticks every 10 s, in a phase unrelated to the fetch: 130 s guarantees a
	// tick at least 120 s after it (125 s left "1 minute ago" when the last tick fell short).
	await page.clock.runFor(130_000);
	expect(asked.length).toBe(count);
	await expect(page.getByText('Updated 2 minutes ago')).toBeVisible();

	// Back in view after more than 60 s: refresh at once, from each uncovered shown trip.
	await setVisible(page, true);
	await expect(cards(page).nth(0).locator('.delay')).toHaveText(`${LRI}+5${PDI}`);
	expect(asked.slice(count).map((p) => p.get('itdTime'))).toEqual(['0943', '1143']);
	await expect(cards(page)).toHaveCount(6);
	await expect(cards(page).nth(1)).toBeFocused();
	await expect(page.getByText('Updated just now')).toBeVisible();

	// Visible: the next refresh comes 60 s later.
	const again = asked.length;
	await page.clock.runFor(60_000);
	await expect.poll(() => asked.length).toBeGreaterThan(again);
});

test('leaving the page aborts the search in flight', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' }, { delayMs: { trip: 1500 } });
	const failed: string[] = [];
	page.on('requestfailed', (r) => {
		if (r.url().includes('XML_TRIP_REQUEST2')) failed.push(r.failure()?.errorText ?? '');
	});
	await page.goto(resultsUrl());
	await expect(
		page.getByRole('status').filter({ hasText: 'Looking for connections…' })
	).toHaveCount(1);
	await page.getByRole('link', { name: 'Departures' }).first().click();
	await expect.poll(() => failed.length).toBe(1);
	expect(failed[0]).toMatch(/ABORTED|cancel/i);
});

test('a broken link says so and leads back to Plan', async ({ page }) => {
	await page.goto('/#/results?f=nothing');
	await expect(page.getByText('This link is incomplete or broken.')).toBeVisible();
	await page.getByRole('link', { name: 'Go to Plan' }).click();
	await expect(page.getByRole('heading', { name: 'Plan a trip' })).toBeVisible();
});

test('Arrive by shows the date when it is not today; Change search refills Plan', async ({
	page
}) => {
	await pinClock(page, '2026-12-19T09:00:00Z');
	await mockEfa(page, { trip: 'trip-hbf-paderborn-arr' });
	await page.goto(resultsUrl({ t: '2026-12-20T12:00', m: 'arr', o: 'c1' }));
	await expect(page.getByText('Arrive by 12:00')).toBeVisible();
	await expect(page.getByText('Sun 20 Dec')).toBeVisible();
	// Arrive-by answers drop the trip arriving 12:05 (after the bound).
	await expect(cards(page)).toHaveCount(4);

	await page.getByRole('link', { name: 'Change search' }).click();
	await expect(page.getByRole('heading', { name: 'Plan a trip' })).toBeVisible();
	await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue('Bielefeld Hbf');
	await expect(page.getByRole('combobox', { name: 'To' })).toHaveValue('Paderborn Hbf');
	await expect(page.getByRole('radio', { name: 'Arrive by' })).toBeChecked();
	await expect(page.getByLabel('Date')).toHaveValue('2026-12-20');
	await expect(page.getByLabel('Time')).toHaveValue('12:00');
	const optionsButton = page.getByRole('button', { name: /^Options(?! for)/ });
	await expect(optionsButton).toHaveAccessibleName(/^Options 1 option changed/);

	// The link's options apply to this search only: the device defaults stay untouched, and the
	// trip is gone from the address (a reload or a copied address doesn't bring it back).
	await expect.poll(() => new URL(page.url()).hash).toBe('#/');
	expect(await storedMaxChanges(page)).toBeNull();
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	await page.waitForURL(/#\/results\?/);
	expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('o')).toBe('c1');
	expect(await storedMaxChanges(page)).toBeNull();

	// A change in the Options sheet is a choice: that is saved as the new default.
	await page.goBack();
	await optionsButton.click();
	const sheet = page.getByRole('dialog', { name: 'Trip options' });
	await sheet
		.getByRole('radiogroup', { name: 'Max changes' })
		.getByRole('radio', { name: '2', exact: true })
		.check();
	await sheet.getByRole('button', { name: 'Done' }).click();
	await expect.poll(() => storedMaxChanges(page)).toBe(2);
});

test('a reloaded Plan link fills the trip but keeps the device options', async ({ page }) => {
	await page.goto(resultsUrl({ o: 'c1' }).replace('#/results?', '#/?'));
	await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue('Bielefeld Hbf');
	await expect.poll(() => new URL(page.url()).hash).toBe('#/');
	expect(await storedMaxChanges(page)).toBeNull();
});

test('Arabic: right to left, times and lines keep Latin digits', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.addInitScript(() =>
		localStorage.setItem('fahrplan:v1', JSON.stringify({ v: 1, locale: 'ar' }))
	);
	await page.goto(resultsUrl());
	await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
	const arCards = page.locator('main ol a');
	await expect(arCards).toHaveCount(4);
	await expect(arCards.nth(0)).toContainText('09:43');
	await expect(arCards.nth(0)).toContainText('RB74');
	expect(await seriousA11yProblems(page)).toEqual([]);
});

test('a journey repeated in one answer is shown once, without crashing', async ({ page }) => {
	const d = dep();
	d.journeys.push(structuredClone(d.journeys[1]));
	await mockEfa(page, { trip: () => d });
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(4);
	await expect(list(page).getByRole('link', { name: /^Departs 09:43,/ })).toHaveCount(1);
});

test('a refresh that could not renew every card does not say "just now"', async ({ page }) => {
	// Eight trips ten minutes apart; each refresh request answers only the trip asked for, so
	// six requests renew six cards and two keep their times.
	const all = rb74Every(10, 8);
	const asked = tripRequests(page);
	let refreshing = false;
	await mockEfa(page, {
		trip: (url) => {
			if (!refreshing) return { ...dep(), journeys: all };
			const t = url.searchParams.get('itdTime')!;
			const at = all.filter((j) => {
				const hm = new Date(j.legs[0].origin.departureTimePlanned as string).toLocaleTimeString(
					'en-GB',
					{ timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }
				);
				return hm.replace(':', '') === t;
			});
			return { ...dep(), journeys: at };
		}
	});
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(8);
	const before = asked.length;
	refreshing = true;
	await page.clock.runFor(70_000);
	await expect.poll(() => asked.length - before).toBe(6);
	await expect(page.getByText('Updated 1 minute ago')).toBeVisible();
	await expect(page.getByText('Updated just now')).toHaveCount(0);
});

test('a trip the planner no longer returns keeps the age of its times', async ({ page }) => {
	const asked = tripRequests(page);
	let refreshing = false;
	await mockEfa(page, {
		trip: () => {
			const d = dep();
			// on refresh, the 10:43 trip is gone from every answer
			if (refreshing) d.journeys.splice(4, 1);
			return d;
		}
	});
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(4);
	const before = asked.length;
	refreshing = true;
	await page.clock.runFor(70_000);
	await expect.poll(() => asked.length - before).toBe(2);
	await expect(page.getByText('Updated 1 minute ago')).toBeVisible();
	await expect(cards(page)).toHaveCount(4);
});

test('a failed refresh keeps the age in view and says so once, politely', async ({ page }) => {
	await mockEfa(page, { trip: 'trip-hbf-paderborn-dep' });
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(4);
	await page.route(EFA_TRIP, (route) =>
		route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'x' })
	);
	await page.clock.runFor(70_000);
	const status = page.getByRole('status').filter({ hasText: "The journey planner didn't answer." });
	await expect(status).toHaveCount(1);
	await expect(page.getByText('Updated 1 minute ago')).toBeVisible();
	await expect(cards(page)).toHaveCount(4);
	await expect(page.locator('main')).not.toContainText(/HTTP|500/);
});

test('cards leaving on a later day than the search show their date', async ({ page }) => {
	await mockEfa(page, {
		trip: (url) => {
			if (url.searchParams.get('itdTime') !== '1043') return dep();
			const d = dep();
			// the RB74 at 00:20 on Monday (23:20 UTC on Sunday)
			const night = shifted(d.journeys[1], 14 * 60 + 37);
			return { ...d, journeys: [d.journeys[4], night] };
		}
	});
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(4);
	await expect(page.getByText('Mon 21 Dec')).toHaveCount(0);
	await page.getByRole('button', { name: 'Later' }).click();
	await expect(cards(page)).toHaveCount(5);
	const night = cards(page).nth(4);
	await expect(night).toContainText('Mon 21 Dec');
	await expect(night).toHaveAccessibleName(/^Mon 21 Dec\. Departs 00:20,/);
	await expect(cards(page).nth(3)).not.toContainText('Dec');
});

test('a second Later tap while the first is loading sends nothing more', async ({ page }) => {
	const asked = tripRequests(page);
	await mockEfa(
		page,
		{ trip: (url) => (url.searchParams.get('itdTime') === '1043' ? laterPage() : dep()) },
		{ delayMs: { 'itdTime=1043': 800 } }
	);
	await page.goto(resultsUrl());
	await expect(cards(page)).toHaveCount(4);
	const later = page.getByRole('button', { name: 'Later' });
	await later.click();
	await expect(later).toHaveAttribute('aria-disabled', 'true');
	// A real tap lands even though the button is marked busy (Playwright would wait for it).
	await later.click({ force: true });
	await expect(cards(page)).toHaveCount(6);
	expect(asked.map((p) => p.get('itdTime'))).toEqual(['0900', '1043']);
	await expect(later).toBeFocused();
});
