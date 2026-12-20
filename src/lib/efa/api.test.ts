import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	_resetAlertsCache,
	_setTimeoutMs,
	alerts,
	departures,
	earlierTrips,
	laterTrips,
	nearbyStops,
	refreshTrips,
	ride,
	searchPlaces,
	trips
} from './api';
import { EfaError } from './client';
import { DEFAULT_OPTIONS } from './options';
import { coordPlace } from './places';
import { journeyKey, parseJourneys } from './trips';
import type { Journey, TripRequest } from './types';

const fixture = (name: string): unknown =>
	JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));

const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

/** A fetch that never answers but rejects when its signal aborts. */
function hangingFetch() {
	return vi.fn((_url: unknown, init?: RequestInit) => {
		return new Promise<Response>((_, reject) => {
			init?.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error));
		});
	});
}

beforeEach(() => {
	_resetAlertsCache();
	_setTimeoutMs(15_000);
});
afterEach(() => vi.unstubAllGlobals());

describe('api', () => {
	it('searches places and nearby stops', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(json(fixture('stopfinder-jahnplatz')))
			.mockResolvedValueOnce(json(fixture('coord-bielefeld')));
		vi.stubGlobal('fetch', fetchMock);
		expect((await searchPlaces('Jahnplatz')).length).toBeGreaterThan(0);
		expect((await nearbyStops({ lat: 52.0293, lon: 8.5325 })).length).toBeGreaterThan(0);
		const url = new URL(fetchMock.mock.calls[1][0] as string);
		expect(url.searchParams.get('type_sf')).toBe('coord');
		expect(url.searchParams.get('name_sf')).toBe('8.53250:52.02930:WGS84[dd.ddddd]');
	});

	it('loads departures and a ride', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(json(fixture('dm-bielefeld-hbf')))
			.mockResolvedValueOnce(json(fixture('stopseq-bielefeld-hbf')));
		vi.stubGlobal('fetch', fetchMock);
		const ds = await departures('de:05711:5500');
		expect(ds).toHaveLength(10);
		const r = await ride({
			lineId: ds[0].lineId,
			stopPointId: ds[0].stopPointId,
			tripCode: ds[0].tripCode,
			planned: ds[0].planned
		});
		expect(r.currentIndex).toBe(3);
	});

	it('requests extra departures and leaves out the skipped ones', async () => {
		const fetchMock = vi
			.fn()
			.mockImplementation(() => Promise.resolve(json(fixture('dm-bielefeld-hbf'))));
		vi.stubGlobal('fetch', fetchMock);
		const all = await departures('de:05711:5500');
		const skip = all
			.slice(0, 3)
			.map((d) => `${d.planned.toISOString()}|${d.line}|${d.direction}|${d.tripCode}`);
		const next = await departures('de:05711:5500', all[0].planned, undefined, skip);
		expect(next).toHaveLength(7);
		expect(new URL(fetchMock.mock.calls[1][0] as string).searchParams.get('limit')).toBe('23');
	});

	it('moves on a minute when the whole page was shown already', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(json(fixture('dm-bielefeld-hbf')))
			.mockResolvedValueOnce(json(fixture('dm-bielefeld-hbf')))
			.mockResolvedValueOnce(json(fixture('dm-koeln-hbf')));
		vi.stubGlobal('fetch', fetchMock);
		const all = await departures('de:05711:5500');
		const skip = all.map(
			(d) => `${d.planned.toISOString()}|${d.line}|${d.direction}|${d.tripCode}`
		);
		const after = new Date('2026-12-18T23:13:00Z');
		const next = await departures('de:05711:5500', after, undefined, skip);
		expect(next.length).toBeGreaterThan(0);
		expect(new URL(fetchMock.mock.calls[2][0] as string).searchParams.get('itdTime')).toBe('0014');
	});

	it('applies keepForRequest to trips', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockImplementation(() => Promise.resolve(json(fixture('trip-hbf-jahnplatz'))))
		);
		const from = coordPlace(52.0293, 8.5325, 'A');
		const req = {
			from,
			to: from,
			when: new Date('2099-01-01T00:00:00Z'),
			mode: 'dep' as const,
			options: DEFAULT_OPTIONS
		};
		expect(await trips(req)).toEqual([]);
		expect((await trips({ ...req, when: new Date(0) })).length).toBeGreaterThan(0);
	});

	it('caches alerts for 5 minutes', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const fetchMock = vi
				.fn()
				.mockImplementation(() => Promise.resolve(json(fixture('addinfo-trimmed'))));
			vi.stubGlobal('fetch', fetchMock);
			expect(await alerts()).toHaveLength(30);
			vi.advanceTimersByTime(4 * 60_000);
			await alerts();
			expect(fetchMock).toHaveBeenCalledTimes(1);
			vi.advanceTimersByTime(61_000);
			await alerts();
			expect(fetchMock).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it('does not cache a failed alerts request', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(new Response('x', { status: 500 }))
			.mockResolvedValueOnce(json(fixture('addinfo-trimmed')));
		vi.stubGlobal('fetch', fetchMock);
		await expect(alerts()).rejects.toMatchObject({ kind: 'http' });
		expect(await alerts()).toHaveLength(30);
	});

	it('maps a timeout to EfaError network', async () => {
		_setTimeoutMs(20);
		vi.stubGlobal('fetch', hangingFetch());
		const err = await departures('x').catch((e: unknown) => e);
		expect(err).toBeInstanceOf(EfaError);
		expect(err).toMatchObject({ kind: 'network' });
	});

	it('rethrows the caller abort untouched', async () => {
		vi.stubGlobal('fetch', hangingFetch());
		const ctrl = new AbortController();
		const p = departures('x', undefined, ctrl.signal).catch((e: unknown) => e);
		ctrl.abort();
		const err = await p;
		expect(err).not.toBeInstanceOf(EfaError);
		expect(err).toMatchObject({ name: 'AbortError' });
	});
});

// ---- paging and refresh -----------------------------------------------------------------------

const A = coordPlace(52.0293, 8.5325, 'A');
const B = coordPlace(51.7134, 8.743, 'B');
const baseReq: TripRequest = {
	from: A,
	to: B,
	when: new Date('2026-12-20T09:00:00Z'),
	mode: 'dep',
	options: DEFAULT_OPTIONS
};

/** A one-ride raw journey departing at `dep` (UTC ISO), 30 min long, optionally late. */
function rawTrip(dep: string, lateMin = 0) {
	const at = (min: number) => new Date(new Date(dep).getTime() + min * 60_000).toISOString();
	return {
		interchanges: 0,
		legs: [
			{
				origin: {
					name: 'A',
					type: 'platform',
					disassembledName: '1',
					departureTimePlanned: dep,
					departureTimeEstimated: at(lateMin)
				},
				destination: {
					name: 'B',
					arrivalTimePlanned: at(30),
					arrivalTimeEstimated: at(30 + lateMin)
				},
				transportation: { disassembledName: 'RE1', product: { class: 13, name: 'Zug' } }
			}
		]
	};
}

const every10 = (count: number, from = '2026-12-20T10:00:00Z') =>
	Array.from({ length: count }, (_, i) =>
		new Date(new Date(from).getTime() + i * 600_000).toISOString()
	);
const journeysAt = (deps: string[], lateMin = 0): Journey[] =>
	parseJourneys({ journeys: deps.map((d) => rawTrip(d, lateMin)) });
const asked = (fetchMock: ReturnType<typeof vi.fn>, i: number) =>
	new URL(fetchMock.mock.calls[i][0] as string).searchParams;

describe('earlierTrips', () => {
	const shown = journeysAt(every10(3));

	it('steps back another 30 min when an answer has nothing before the first shown', async () => {
		const fetchMock = vi
			.fn()
			// first try: only the first shown trip again (it arrives too late for the bound anyway)
			.mockResolvedValueOnce(json({ journeys: [rawTrip('2026-12-20T10:00:00Z')] }))
			.mockResolvedValueOnce(json({ journeys: [rawTrip('2026-12-20T09:20:00Z')] }));
		vi.stubGlobal('fetch', fetchMock);
		const found = await earlierTrips(baseReq, shown);
		expect(found.map((j) => j.legs[0].from.depPlanned!.toISOString())).toEqual([
			'2026-12-20T09:20:00.000Z'
		]);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		// first shown arrives 10:30 UTC = 11:30 Berlin; arrive by 11:29, then 10:59
		expect(asked(fetchMock, 0).get('itdTripDateTimeDepArr')).toBe('arr');
		expect(asked(fetchMock, 0).get('itdTime')).toBe('1129');
		expect(asked(fetchMock, 1).get('itdTime')).toBe('1059');
	});

	it('gives up after three tries', async () => {
		const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(json({ journeys: null })));
		vi.stubGlobal('fetch', fetchMock);
		expect(await earlierTrips(baseReq, shown)).toEqual([]);
		expect(fetchMock).toHaveBeenCalledTimes(3);
		expect(asked(fetchMock, 2).get('itdTime')).toBe('1029');
	});

	it('asks nothing when nothing is shown', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		expect(await earlierTrips(baseReq, [])).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

describe('laterTrips', () => {
	it('asks from the last shown minute and keeps what it gets', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				json({ journeys: [rawTrip('2026-12-20T10:20:00Z'), rawTrip('2026-12-20T10:30:00Z')] })
			);
		vi.stubGlobal('fetch', fetchMock);
		const found = await laterTrips(baseReq, journeysAt(every10(3)));
		expect(found).toHaveLength(2);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(asked(fetchMock, 0).get('itdTime')).toBe('1120');
	});

	it('asks once more a minute later when the answer only repeats shown trips', async () => {
		const shown = journeysAt(every10(3));
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(json({ journeys: [rawTrip('2026-12-20T10:20:00Z')] }))
			.mockResolvedValueOnce(json({ journeys: [rawTrip('2026-12-20T10:45:00Z')] }));
		vi.stubGlobal('fetch', fetchMock);
		const found = await laterTrips(baseReq, shown);
		expect(found.map((j) => j.legs[0].from.depPlanned!.toISOString())).toEqual([
			'2026-12-20T10:45:00.000Z'
		]);
		expect(asked(fetchMock, 1).get('itdTime')).toBe('1121');
		expect(asked(fetchMock, 1).get('itdTripDateTimeDepArr')).toBe('dep');
	});

	it('does not retry an empty answer', async () => {
		const fetchMock = vi.fn().mockResolvedValue(json({ journeys: null }));
		vi.stubGlobal('fetch', fetchMock);
		expect(await laterTrips(baseReq, journeysAt(every10(3)))).toEqual([]);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});

describe('refreshTrips', () => {
	/** EFA stand-in: the next five trips of `all` from the requested Berlin time, 4 min late. */
	function board(all: string[], leaveOut: string[] = []) {
		return vi.fn((url: string) => {
			const p = new URL(url).searchParams;
			const t = p.get('itdTime')!;
			const from = new Date(
				`${p.get('itdDate')!.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')}T${t.slice(0, 2)}:${t.slice(2)}:00+01:00`
			);
			const next = all
				.filter((d) => !leaveOut.includes(d) && new Date(d) >= from)
				.slice(0, 5)
				.map((d) => rawTrip(d, 4));
			return Promise.resolve(json({ journeys: next }));
		});
	}

	it('re-asks from each uncovered shown trip until all are fresh', async () => {
		const deps = every10(7);
		const fetchMock = board(deps);
		vi.stubGlobal('fetch', fetchMock);
		const shown = journeysAt(deps);
		const fresh = await refreshTrips({ ...baseReq, mode: 'arr' }, shown);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(asked(fetchMock, 0).get('itdTripDateTimeDepArr')).toBe('dep');
		expect(asked(fetchMock, 0).get('itdTime')).toBe('1100');
		expect(asked(fetchMock, 1).get('itdTime')).toBe('1150');
		expect(fresh.map(journeyKey).sort()).toEqual(shown.map(journeyKey).sort());
		expect(
			fresh.every((j) => j.legs[0].from.depLive!.getTime() > j.legs[0].from.depPlanned!.getTime())
		).toBe(true);
	});

	it('moves past a shown trip the planner no longer returns, and adds no strangers', async () => {
		const deps = every10(6);
		const fetchMock = board([...deps, '2026-12-20T10:05:00Z'], [deps[1]]);
		vi.stubGlobal('fetch', fetchMock);
		const shown = journeysAt(deps);
		const fresh = await refreshTrips(baseReq, shown);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(asked(fetchMock, 1).get('itdTime')).toBe('1110');
		expect(fresh.map((j) => j.legs[0].from.depPlanned!.toISOString()).sort()).toEqual(
			[deps[0], deps[2], deps[3], deps[4], deps[5]].map((d) => new Date(d).toISOString())
		);
	});

	it('sends at most six requests', async () => {
		const deps = every10(40);
		const fetchMock = vi.fn((url: string) => {
			void url;
			return Promise.resolve(json({ journeys: [] }));
		});
		vi.stubGlobal('fetch', fetchMock);
		expect(await refreshTrips(baseReq, journeysAt(deps))).toEqual([]);
		expect(fetchMock).toHaveBeenCalledTimes(6);
	});
});
