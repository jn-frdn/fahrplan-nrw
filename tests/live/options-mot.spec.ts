import { expect, test, type Page } from '@playwright/test';
import { efaUrl } from '../../src/lib/efa/client';
import { DEFAULT_OPTIONS, MOT_GROUPS, optionsToParams } from '../../src/lib/efa/options';

const BIELEFELD = 'de:05711:5500';
const PADERBORN = 'de:05774:7000';
const JAHNPLATZ = 'de:05711:5272';
const KOELN = 'de:05315:11201';

/** Next Monday, Berlin-agnostic calendar date (yyyymmdd). */
function nextMonday(): string {
	const d = new Date();
	d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
}

interface Ride {
	cls: number;
	product: string;
	line: string;
}

async function rides(
	page: Page,
	from: string,
	to: string,
	time: string,
	extra: Record<string, string>
): Promise<Ride[]> {
	const url = efaUrl('XML_TRIP_REQUEST2', {
		type_origin: 'any',
		name_origin: from,
		type_destination: 'any',
		name_destination: to,
		itdDate: nextMonday(),
		itdTime: time,
		itdTripDateTimeDepArr: 'dep',
		calcNumberOfTrips: '8',
		useRealtime: '1',
		...extra
	});
	return page.evaluate(async (u) => {
		const res = await fetch(u, {
			mode: 'cors',
			credentials: 'omit',
			referrerPolicy: 'no-referrer'
		});
		const json = (await res.json()) as {
			journeys?:
				| {
						legs?: {
							transportation?: {
								name?: string;
								number?: string;
								product?: { name?: string; class?: number };
							};
						}[];
				  }[]
				| null;
		};
		const out: Ride[] = [];
		for (const j of json.journeys ?? [])
			for (const l of j.legs ?? []) {
				const p = l.transportation?.product;
				if (typeof p?.class !== 'number' || p.class >= 90) continue;
				out.push({
					cls: p.class,
					product: p.name ?? '?',
					line: l.transportation?.number || l.transportation?.name || '?'
				});
			}
		return out;
	}, url);
}

test.beforeEach(async ({ page }) => {
	await page.goto('/');
});

// Exploratory probe (MOT_PROBE=1): excludes each exclMOT index 0-19 on several routes and
// prints which product classes and lines disappear. This is where MOT_GROUPS came from.
test('probe exclMOT 0-19', async ({ page }) => {
	test.skip(!process.env.MOT_PROBE, 'set MOT_PROBE=1 to run the probe');
	test.setTimeout(600_000);
	const routes: [string, string, string, string][] = [
		['Bielefeld Hbf', BIELEFELD, 'Paderborn Hbf', PADERBORN],
		['Bielefeld Hbf', BIELEFELD, 'Jahnplatz', JAHNPLATZ],
		['Bielefeld Hbf', BIELEFELD, 'Koeln Hbf', KOELN],
		['Koeln Hbf', KOELN, 'Neumarkt', 'de:05315:11111'],
		['Koeln Hbf', KOELN, 'Ebertplatz', 'de:05315:11810'],
		['Koeln Hbf', KOELN, 'Duesseldorf Hbf', 'de:05111:18235'],
		['Bielefeld Hbf', BIELEFELD, 'Sennestadt', 'de:05711:9024'],
		['Paderborn Hbf', PADERBORN, 'Schloss Neuhaus', 'de:05774:40312'],
		['Dortmund Hbf', 'de:05913:131', 'Bochum Hbf', 'de:05911:5194'],
		['Essen Hbf', 'de:05113:9289', 'Duesseldorf Hbf', 'de:05111:18235']
	];
	const fmt = (r: Ride[]) => [...new Set(r.map((x) => `${x.cls}/${x.product}/${x.line}`))].sort();
	for (const [fromName, from, toName, to] of routes) {
		for (const time of ['0900', '2230']) {
			const label = `${fromName}->${toName} ${time}`;
			const base = fmt(await rides(page, from, to, time, {}));
			console.log(`BASE ${label}: ${base.join(' ')}`);
			for (let i = 0; i < 20; i++) {
				const got = fmt(
					await rides(page, from, to, time, { excludedMeans: 'checkbox', [`exclMOT_${i}`]: '1' })
				);
				const gone = base.filter((x) => !got.includes(x));
				if (gone.length) console.log(`EXCL ${i} ${label}: gone ${gone.join(' ')}`);
			}
		}
	}
});

function excluded(group: keyof typeof MOT_GROUPS): Record<string, string> {
	const modes = { ...DEFAULT_OPTIONS.modes, [group]: false };
	return optionsToParams({ ...DEFAULT_OPTIONS, modes });
}

test('excluding regional removes RB/RE on Bielefeld -> Paderborn', async ({ page }) => {
	const base = await rides(page, BIELEFELD, PADERBORN, '0900', {});
	expect(base.some((r) => /^R[BE]/.test(r.line))).toBe(true);
	const got = await rides(page, BIELEFELD, PADERBORN, '0900', excluded('regional'));
	expect(got.filter((r) => /^R[BE]/.test(r.line) || r.cls === 13)).toEqual([]);
});

test('excluding bus removes buses on Paderborn Hbf -> Schloss Neuhaus', async ({ page }) => {
	// From Bielefeld Hbf to Jahnplatz only the Stadtbahn runs by day, so the bus check uses Paderborn.
	const neuhaus = 'de:05774:40312';
	const base = await rides(page, PADERBORN, neuhaus, '0900', {});
	expect(base.some((r) => MOT_GROUPS.bus.includes(r.cls))).toBe(true);
	const got = await rides(page, PADERBORN, neuhaus, '0900', excluded('bus'));
	expect(got.filter((r) => MOT_GROUPS.bus.includes(r.cls))).toEqual([]);
});

test('excluding tram removes the Stadtbahn on Bielefeld Hbf -> Jahnplatz', async ({ page }) => {
	const base = await rides(page, BIELEFELD, JAHNPLATZ, '0900', {});
	expect(base.some((r) => r.cls === 3)).toBe(true);
	const got = await rides(page, BIELEFELD, JAHNPLATZ, '0900', excluded('tram'));
	expect(got.filter((r) => r.cls === 3)).toEqual([]);
});

test('excluding longDistance removes long-distance trains on Bielefeld Hbf -> Koeln Hbf', async ({
	page
}) => {
	const base = await rides(page, BIELEFELD, KOELN, '0900', {});
	expect(base.some((r) => MOT_GROUPS.longDistance.includes(r.cls))).toBe(true);
	const got = await rides(page, BIELEFELD, KOELN, '0900', excluded('longDistance'));
	expect(got.filter((r) => MOT_GROUPS.longDistance.includes(r.cls))).toEqual([]);
});

test('excluding sbahn removes S-Bahn on Dortmund Hbf -> Bochum Hbf', async ({ page }) => {
	const base = await rides(page, 'de:05913:131', 'de:05911:5194', '0900', {});
	expect(base.some((r) => r.cls === 1)).toBe(true);
	const got = await rides(page, 'de:05913:131', 'de:05911:5194', '0900', excluded('sbahn'));
	expect(got.filter((r) => r.cls === 1)).toEqual([]);
});
