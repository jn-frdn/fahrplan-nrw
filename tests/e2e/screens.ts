// Every screen of the app, reachable offline from fixtures, for the matrix specs (a11y, i18n,
// pseudo, privacy). `open` leaves the page on the screen with its content loaded.
import { blockTiles, expect, mockEfa, pinClock, type Page } from './helpers';

// Sunday 20 Dec 2026, 08:55 Berlin: the recorded trip fixture was asked for 09:00.
const NOW = '2026-12-20T07:55:00Z';
const PLAN = new URLSearchParams({
	f: 'de:05711:5500',
	fn: 'Bielefeld Hbf',
	fla: '52.029',
	flo: '8.533',
	fk: 'stop',
	to: 'de:05774:7000',
	ton: 'Paderborn Hbf',
	tola: '51.713',
	tolo: '8.743',
	tok: 'stop',
	t: '2026-12-20T09:00',
	m: 'dep'
});
const BOARD = new URLSearchParams({ s: 'de:05711:5500', sn: 'Bielefeld Hbf' });

/** Pin the clock, block tiles and answer every EFA endpoint from fixtures. Call before goto. */
export async function setupScreens(page: Page): Promise<void> {
	await pinClock(page, NOW);
	await blockTiles(page);
	await mockEfa(page, {
		stopfinder: 'stopfinder-jahnplatz',
		dm: 'dm-bielefeld-hbf',
		trip: 'trip-hbf-paderborn-dep',
		stopseq: 'stopseq-bielefeld-hbf',
		addinfo: 'addinfo-trimmed'
	});
}

export type Screen = { name: string; open: (page: Page) => Promise<void> };

const heading = (page: Page) => expect(page.getByRole('heading', { level: 1 })).toBeVisible();

export const SCREENS: Screen[] = [
	{
		name: 'plan',
		open: async (page) => {
			await page.goto('/');
			await heading(page);
		}
	},
	{
		name: 'results',
		open: async (page) => {
			await page.goto(`/#/results?${PLAN}`);
			await expect(page.locator('main a[href*="connection"]').first()).toBeVisible();
		}
	},
	{
		name: 'connection',
		open: async (page) => {
			await page.goto(`/#/results?${PLAN}`);
			await page.locator('main a[href*="connection"]').first().click();
			await expect(page).toHaveURL(/connection/);
			await heading(page);
		}
	},
	{
		name: 'departures',
		open: async (page) => {
			await page.goto(`/#/departures?${BOARD}`);
			await expect(page.locator('ul.board > li').first()).toBeVisible();
		}
	},
	{
		name: 'ride',
		open: async (page) => {
			await page.goto(`/#/departures?${BOARD}`);
			await page.locator('ul.board > li').first().getByRole('link').click();
			await expect(page.locator('ol.stops > li').first()).toBeVisible();
		}
	},
	{
		name: 'nearby',
		open: async (page) => {
			await page.goto('/#/nearby');
			await heading(page);
		}
	},
	{
		name: 'saved',
		open: async (page) => {
			await page.goto('/#/saved');
			await heading(page);
		}
	},
	{
		name: 'disruptions',
		open: async (page) => {
			await page.goto('/#/disruptions');
			await heading(page);
		}
	},
	{
		name: 'about',
		open: async (page) => {
			await page.goto('/#/about');
			await heading(page);
		}
	}
];
