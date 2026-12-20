import { blockTiles, expect, fixture, mockEfa, pinClock, test, type Page } from './helpers';

// Departures and ride view. The recorded board starts 00:13 Berlin time on Sat 19 Dec 2026.
const NOW = '2026-12-18T23:10:00Z';
const HBF = new URLSearchParams({ s: 'de:05711:5500', sn: 'Bielefeld Hbf' });
const KOELN = new URLSearchParams({ s: 'de:05315:11201', sn: 'Köln Hbf' });

type Ev = Record<string, unknown> & { departureTimePlanned: string };
type Board = { stopEvents: Ev[] } & Record<string, unknown>;
const board = (name: string): Board => structuredClone(fixture(name)) as Board;

test.beforeEach(async ({ page }) => {
	await pinClock(page, NOW);
	await blockTiles(page);
});

const rows = (page: Page) => page.locator('ul.board > li');

test('board shows time, delay, line, direction, platform and cancelled rows', async ({ page }) => {
	const d = board('dm-bielefeld-hbf');
	d.stopEvents[1].realtimeStatus = ['CANCELLED'];
	await mockEfa(page, { dm: () => d });
	await page.goto(`/#/departures?${HBF}`);
	await expect(page.getByRole('heading', { level: 1, name: 'Bielefeld Hbf' })).toBeVisible();
	await expect(rows(page)).toHaveCount(10);
	const first = rows(page).first();
	await expect(first).toContainText('00:13');
	await expect(first).toContainText('Gleis 3 (U)');
	await expect(first.locator('.dir')).not.toBeEmpty();
	await expect(rows(page).nth(1)).toContainText('Cancelled');
	await expect(rows(page).nth(2)).toContainText('+2');
});

test('filter chips by line type and platform narrow the list', async ({ page }) => {
	await mockEfa(page, { dm: 'dm-bielefeld-hbf' });
	await page.goto(`/#/departures?${HBF}`);
	await expect(rows(page)).toHaveCount(10);
	await page.locator('[data-chip="platform"]', { hasText: 'Gleis 3 (U)' }).click();
	await expect(rows(page)).toHaveCount(4);
	await page.locator('[data-chip="platform"]', { hasText: 'Gleis 3 (U)' }).click();
	await page.locator('[data-chip="mode"]').first().click();
	const n = await rows(page).count();
	expect(n).toBeGreaterThan(0);
	expect(n).toBeLessThan(10);
});

test('Later adds the next page without repeating or skipping', async ({ page }) => {
	const template = board('dm-bielefeld-hbf');
	const base = new Date('2026-12-18T23:11:00Z').getTime();
	// 30 departures; three share minute 19 (positions 19, 20, 21), so page 1 (20) ends inside it.
	const minuteOf = (i: number) => (i < 19 ? i : i < 22 ? 19 : i - 2);
	const all = Array.from({ length: 30 }, (_, i) => {
		const e = structuredClone(template.stopEvents[0]) as Ev & {
			transportation: { disassembledName: string; properties: { tripCode: string } };
		};
		e.departureTimePlanned = new Date(base + minuteOf(i) * 60_000).toISOString();
		delete e.departureTimeEstimated;
		e.transportation.disassembledName = `L${i}`;
		e.transportation.properties.tripCode = String(i);
		return e;
	});
	await mockEfa(page, {
		dm: (url) => {
			const t = url.searchParams.get('itdTime');
			let list = all;
			if (t) {
				// Berlin time HHMM on 20261219 = UTC + 1 h
				const from = Date.UTC(2026, 11, 19, Number(t.slice(0, 2)) - 1, Number(t.slice(2)));
				list = all.filter((e) => new Date(e.departureTimePlanned).getTime() >= from);
				list = [all[2], ...list]; // a delayed departure listed again, as the real service does
			}
			return { ...template, stopEvents: list.slice(0, Number(url.searchParams.get('limit'))) };
		}
	});
	await page.goto(`/#/departures?${HBF}`);
	await expect(rows(page)).toHaveCount(20);
	await page.getByRole('button', { name: 'Later' }).click();
	await expect(rows(page)).toHaveCount(30);
	const lines = await rows(page).locator('.line-badge bdi').allTextContents();
	expect(new Set(lines).size).toBe(30);
});

test('refreshes every 30 s, only while the tab is visible', async ({ page }) => {
	let requests = 0;
	await mockEfa(page, {
		dm: () => {
			requests++;
			return fixture('dm-bielefeld-hbf');
		}
	});
	await page.goto(`/#/departures?${HBF}`);
	await expect(rows(page)).toHaveCount(10);
	expect(requests).toBe(1);
	await page.clock.runFor(31_000);
	await expect.poll(() => requests).toBe(2);
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
	});
	await page.clock.runFor(95_000);
	expect(requests).toBe(2);
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => 'visible'
		});
		document.dispatchEvent(new Event('visibilitychange'));
	});
	await expect.poll(() => requests).toBe(3);
});

test('a saved stop is listed on the pick screen', async ({ page }) => {
	await mockEfa(page, { dm: 'dm-bielefeld-hbf' });
	await page.goto(`/#/departures?${HBF}`);
	await page.getByRole('button', { name: 'Save stop' }).click();
	await expect(page.getByRole('button', { name: 'Remove from saved' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await page.goto('/#/departures');
	await page.getByRole('link', { name: 'Bielefeld Hbf' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Bielefeld Hbf' })).toBeVisible();
	await expect(rows(page)).toHaveCount(10);
});

test('a departure opens the ride view with live times and the boarding stop marked', async ({
	page
}) => {
	await mockEfa(page, { dm: 'dm-bielefeld-hbf', stopseq: 'stopseq-bielefeld-hbf' });
	await page.goto(`/#/departures?${HBF}`);
	await rows(page).first().getByRole('link').click();
	await expect(page.getByRole('heading', { name: 'Stops' })).toBeVisible();
	await expect(page.locator('ol.stops > li')).toHaveCount(11);
	await expect(page.locator('li.here')).toContainText('Your stop');
	await expect(page.locator('li.here')).toContainText('Hauptbahn');
	await expect(page.getByRole('figure', { name: 'Map of the route' })).toBeVisible();
});

test('Köln Hbf works the same', async ({ page }) => {
	await mockEfa(page, { dm: 'dm-koeln-hbf' });
	await page.goto(`/#/departures?${KOELN}`);
	await expect(page.getByRole('heading', { level: 1, name: 'Köln Hbf' })).toBeVisible();
	await expect(rows(page)).toHaveCount(10);
});
