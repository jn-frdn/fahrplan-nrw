import { expect, test } from '@playwright/test';
import { efaUrl } from '../../src/lib/efa/client';
import { berlinParts, parseEfaTime } from '../../src/lib/efa/time';

// Every endpoint must be readable from a foreign origin. A TypeError from fetch means CORS failed.
async function read(page: import('@playwright/test').Page, url: string) {
	return page.evaluate(async (u) => {
		try {
			const res = await fetch(u, {
				mode: 'cors',
				credentials: 'omit',
				referrerPolicy: 'no-referrer'
			});
			const text = await res.text();
			let json: unknown = null;
			try {
				json = JSON.parse(text);
			} catch {
				/* leave null */
			}
			return { ok: res.ok, status: res.status, json, error: null as string | null };
		} catch (e) {
			return { ok: false, status: 0, json: null, error: String(e) };
		}
	}, url);
}

const DM = {
	type_dm: 'stop',
	name_dm: 'de:05711:5500',
	mode: 'direct',
	useRealtime: '1',
	limit: '5'
};

test.beforeEach(async ({ page }) => {
	await page.goto('/');
});

test('stop finder, any', async ({ page }) => {
	const r = await read(
		page,
		efaUrl('XML_STOPFINDER_REQUEST', { type_sf: 'any', name_sf: 'Jahnplatz' })
	);
	expect(r.error).toBeNull();
	expect(r.ok).toBe(true);
});

test('stop finder, coord', async ({ page }) => {
	const r = await read(
		page,
		efaUrl('XML_STOPFINDER_REQUEST', {
			type_sf: 'coord',
			name_sf: '8.5325:52.0293:WGS84[dd.ddddd]'
		})
	);
	expect(r.error).toBeNull();
	expect(r.ok).toBe(true);
});

test('departure monitor', async ({ page }) => {
	const r = await read(page, efaUrl('XML_DM_REQUEST', DM));
	expect(r.error).toBeNull();
	expect(r.ok).toBe(true);
});

test('departure monitor, unknown stop is a readable answer', async ({ page }) => {
	const r = await read(page, efaUrl('XML_DM_REQUEST', { ...DM, name_dm: 'de:00000:0' }));
	expect(r.error).toBeNull();
	expect(r.status).toBeGreaterThan(0);
});

test('trip', async ({ page }) => {
	const r = await read(
		page,
		efaUrl('XML_TRIP_REQUEST2', {
			type_origin: 'any',
			name_origin: 'de:05711:5500',
			type_destination: 'any',
			name_destination: 'Bielefeld, Jahnplatz',
			itdTripDateTimeDepArr: 'dep',
			calcNumberOfTrips: '5',
			useRealtime: '1'
		})
	);
	expect(r.error).toBeNull();
	expect(r.ok).toBe(true);
});

test('stop sequence of a real vehicle', async ({ page }) => {
	const dm = await read(page, efaUrl('XML_DM_REQUEST', DM));
	interface Event {
		departureTimePlanned: string;
		location: { id: string };
		transportation: { id: string; properties: { tripCode: string | number } };
	}
	const event = (dm.json as { stopEvents?: Event[] } | null)?.stopEvents?.[0];
	expect(event, 'departure monitor returned an event').toBeTruthy();
	const planned = parseEfaTime(event!.departureTimePlanned);
	expect(planned).not.toBeNull();
	const { date, time } = berlinParts(planned!);
	const r = await read(
		page,
		efaUrl('XML_STOPSEQCOORD_REQUEST', {
			line: event!.transportation.id,
			stop: event!.location.id,
			tripCode: String(event!.transportation.properties.tripCode),
			date,
			time,
			tStOTType: 'all',
			useRealtime: '1'
		})
	);
	expect(r.error).toBeNull();
	expect(r.ok).toBe(true);
});

test('additional info', async ({ page }) => {
	const r = await read(page, efaUrl('XML_ADDINFO_REQUEST', {}));
	expect(r.error).toBeNull();
	expect(r.ok).toBe(true);
});
