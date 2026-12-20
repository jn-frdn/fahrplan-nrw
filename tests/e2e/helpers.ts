// Shared e2e helpers. Specs import `test` and `expect` from here: the extended `test` makes
// every request that leaves the app origin fail the test unless a helper below handles it,
// so no e2e run ever touches the real network.
import { readFileSync } from 'node:fs';
import { test as base, expect, type Page, type Route } from '@playwright/test';

export { expect, type Page };

const EFA = 'https://www.westfalenfahrplan.de/nwl-efa/';
const TILES = 'https://fahrplan-tiles.01j.uk/';

const ENDPOINTS = {
	stopfinder: 'XML_STOPFINDER_REQUEST',
	dm: 'XML_DM_REQUEST',
	trip: 'XML_TRIP_REQUEST2',
	stopseq: 'XML_STOPSEQCOORD_REQUEST',
	addinfo: 'XML_ADDINFO_REQUEST'
} as const;

export type EfaRoute = keyof typeof ENDPOINTS;
/** A fixture name in tests/fixtures (without .json), or a function building the answer. */
export type EfaAnswer = string | ((url: URL) => unknown);

const unexpected = new WeakMap<Page, string[]>();

function record(page: Page, what: string): void {
	const list = unexpected.get(page) ?? [];
	list.push(what);
	unexpected.set(page, list);
}

/** The parsed JSON of tests/fixtures/<name>.json. */
export function fixture(name: string): unknown {
	return JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));
}

const routeOf = (url: URL): EfaRoute | undefined =>
	(Object.keys(ENDPOINTS) as EfaRoute[]).find((k) => url.pathname.endsWith(`/${ENDPOINTS[k]}`));

/**
 * Pick the delay for a request. Keys are a route name (`stopfinder`) for every request of that
 * endpoint, or `param=value` (`name_sf=Ja`) for requests carrying exactly that parameter value;
 * a `param=value` key wins over a route key.
 */
function delayFor(url: URL, route: EfaRoute, delays: Record<string, number>): number {
	for (const [key, ms] of Object.entries(delays)) {
		const eq = key.indexOf('=');
		if (eq > 0 && url.searchParams.get(key.slice(0, eq)) === key.slice(eq + 1)) return ms;
	}
	return delays[route] ?? 0;
}

/** Fulfil, ignoring the error Playwright raises when the page aborted the request meanwhile. */
async function settle(fn: () => Promise<void>): Promise<void> {
	try {
		await fn();
	} catch {
		// the app aborted the request (a superseded suggestion search): nothing to answer
	}
}

/**
 * Serve EFA answers from fixtures. A request to an endpoint without an entry in `routes` falls
 * back to an earlier mockEfa (so a spec can mock one endpoint for all its tests in beforeEach),
 * else to the no-network guard, which fails the test.
 */
export async function mockEfa(
	page: Page,
	routes: Partial<Record<EfaRoute, EfaAnswer>>,
	opts: { delayMs?: Record<string, number> } = {}
): Promise<void> {
	await page.route(`${EFA}**`, async (route: Route) => {
		const url = new URL(route.request().url());
		const name = routeOf(url);
		const answer = name ? routes[name] : undefined;
		if (!name || answer === undefined) {
			await settle(() => route.fallback());
			return;
		}
		const ms = delayFor(url, name, opts.delayMs ?? {});
		if (ms > 0) await new Promise((r) => setTimeout(r, ms));
		const body = typeof answer === 'string' ? fixture(answer) : answer(url);
		await settle(() =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				headers: { 'access-control-allow-origin': '*' },
				body: JSON.stringify(body)
			})
		);
	});
}

/** Map tiles never load in e2e (the map must cope); not counted as unexpected requests. */
export async function blockTiles(page: Page): Promise<void> {
	await page.route(`${TILES}**`, (route) => route.abort('blockedbyclient'));
}

/** Start the page's clock at `iso` (it then runs on normally). Call before page.goto. */
export async function pinClock(page: Page, iso: string): Promise<void> {
	await page.clock.install({ time: new Date(iso) });
}

/**
 * The first-visit notice is hidden by default (it would sit over the bottom bar in every test);
 * `test.use({ showNotice: true })` brings it back. Hidden with a constructed stylesheet, so the
 * stored state stays exactly what the test wrote.
 */
export const test = base.extend<{ noNetwork: void; showNotice: boolean }>({
	showNotice: [false, { option: true }],
	page: async ({ page, showNotice }, use) => {
		if (!showNotice) {
			await page.addInitScript(() => {
				const sheet = new CSSStyleSheet();
				sheet.replaceSync('[data-notice]{display:none!important}');
				document.adoptedStyleSheets = [sheet];
			});
		}
		await use(page);
	},
	noNetwork: [
		async ({ page, baseURL }, use) => {
			const origin = new URL(baseURL ?? 'http://localhost:4183').origin;
			await page.route(
				(url) => url.origin !== origin,
				async (route) => {
					record(page, route.request().url());
					await settle(() => route.abort('blockedbyclient'));
				}
			);
			await use();
			expect(unexpected.get(page) ?? [], 'requests that were not mocked').toEqual([]);
		},
		{ auto: true }
	]
});
