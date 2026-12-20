// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from './options';
import { coordPlace } from './places';
import { dayOffset } from './time';
import type { Journey, Place, TripRequest } from './types';
import {
	arrival,
	departure,
	earlierRequest,
	journeyKey,
	keepForRequest,
	laterRequest,
	mergeJourneys,
	onlyBefore,
	parseJourneys,
	replaceShown,
	steps,
	tightChanges,
	tripParams
} from './trips';

const fixture = (name: string): unknown =>
	JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));

const hbf: Place = {
	id: 'de:05711:5500',
	name: 'Bielefeld Hbf',
	lat: 52.029,
	lon: 8.533,
	kind: 'stop'
};
const pb: Place = { id: 'de:05774:7131', name: 'Paderborn Hbf', lat: 51.7, lon: 8.7, kind: 'stop' };

function req(over: Partial<TripRequest>): TripRequest {
	return {
		from: hbf,
		to: pb,
		when: new Date('2026-12-20T11:00:00Z'),
		mode: 'dep',
		options: DEFAULT_OPTIONS,
		...over
	};
}

interface RawLegOpts {
	cls?: number;
	line?: string;
	dir?: string;
	from?: string;
	to?: string;
	dep: string;
	arr: string;
	depLive?: string;
	arrLive?: string;
	status?: string[];
	duration?: number;
}

/** A synthetic EFA leg. Times are UTC "HH:MM" on 2026-12-20 unless a full ISO string is given. */
function rawLeg(o: RawLegOpts) {
	const t = (v: string) => (v.includes('T') ? v : `2026-12-20T${v}:00Z`);
	return {
		duration: o.duration,
		origin: {
			id: `id-${o.from ?? 'A'}`,
			name: o.from ?? 'A',
			type: 'platform',
			disassembledName: 'Gleis 3',
			coord: [52.0, 8.5],
			departureTimePlanned: t(o.dep),
			...(o.depLive ? { departureTimeEstimated: t(o.depLive) } : {}),
			...(o.status ? { realtimeStatus: o.status } : {})
		},
		destination: {
			id: `id-${o.to ?? 'B'}`,
			name: o.to ?? 'B',
			type: 'stop',
			arrivalTimePlanned: t(o.arr),
			...(o.arrLive ? { arrivalTimeEstimated: t(o.arrLive) } : {})
		},
		transportation: {
			id: `tr-${o.line ?? 'L1'}`,
			disassembledName: o.line ?? 'L1',
			product: { class: o.cls ?? 13, name: 'Zug' },
			destination: { name: o.dir ?? 'Dir' },
			properties: { tripCode: 7 }
		},
		coords: [
			[52.0, 8.5],
			[52.1, 8.6]
		]
	};
}

function journeyOf(...legs: ReturnType<typeof rawLeg>[]): Journey {
	return parseJourneys({ journeys: [{ interchanges: 1, legs }] })[0];
}

describe('parseJourneys', () => {
	it.each([
		[97, 'stay'],
		[98, 'none'],
		[99, 'walk'],
		[100, 'walk'],
		[105, 'walk'],
		[13, 'ride']
	])('product class %i is %s', (cls, kind) => {
		const j = journeyOf(rawLeg({ cls, dep: '10:00', arr: '10:10' }));
		expect(j.legs[0].kind).toBe(kind);
		expect(j.legs[0].productClass).toBe(cls);
	});

	it('flags cancellation on leg, origin or destination', () => {
		const leg = rawLeg({ dep: '10:00', arr: '10:10' });
		const plain = journeyOf(leg).legs[0];
		expect(plain.cancelled).toBe(false);
		expect(journeyOf({ ...leg, isCancelled: true } as never).legs[0].cancelled).toBe(true);
		expect(
			journeyOf({ ...leg, realtimeStatus: ['TRIP_CANCELLED'] } as never).legs[0].cancelled
		).toBe(true);
		expect(
			journeyOf(rawLeg({ dep: '10:00', arr: '10:10', status: ['TRIP_CANCELLED'] })).legs[0]
				.cancelled
		).toBe(true);
		const dest = {
			...leg,
			destination: { ...leg.destination, realtimeStatus: ['TRIP_CANCELLED'] }
		};
		expect(journeyOf(dest).legs[0].cancelled).toBe(true);
	});

	it('has no live data without an estimated time', () => {
		const l = journeyOf(rawLeg({ dep: '10:00', arr: '10:10' })).legs[0];
		expect(l.from.depLive).toBeUndefined();
		expect(l.to.arrLive).toBeUndefined();
		expect(l.from.depPlanned).toEqual(new Date('2026-12-20T10:00:00Z'));
	});

	it('reads path, platform, coordinates, stops and walk distance', () => {
		const raw = rawLeg({ dep: '10:00', arr: '10:10' });
		const l = journeyOf({
			...raw,
			distance: 123,
			stopSequence: [raw.origin, raw.destination]
		} as never).legs[0];
		expect(l.path).toEqual([
			[52.0, 8.5],
			[52.1, 8.6]
		]);
		expect(l.from.platform).toBe('Gleis 3');
		expect(l.to.platform).toBe('');
		expect([l.from.lat, l.from.lon]).toEqual([52.0, 8.5]);
		expect(l.stops.map((s) => s.name)).toEqual(['A', 'B']);
		expect(l.tripCode).toBe('7');
		expect(l.walkMetres).toBeUndefined(); // only walk legs carry a distance
		const w = journeyOf({
			...raw,
			distance: 123,
			transportation: { product: { class: 100 } }
		} as never);
		expect(w.legs[0].walkMetres).toBe(123);
	});

	it('gives each stop or platform the stop ID its departures board uses', () => {
		const raw = rawLeg({ dep: '10:00', arr: '10:10' });
		const origin = { ...raw.origin, parent: { id: 'de:05711:5500', type: 'stop' } };
		const address = { id: 'streetID:1', name: 'Somewhere 1', type: 'address' };
		const l = journeyOf({ ...raw, origin, stopSequence: [origin, address] } as never).legs[0];
		expect(l.from.stopId).toBe('de:05711:5500'); // a platform: its parent stop
		expect(l.to.stopId).toBe('id-B'); // already a stop
		expect(l.stops[1].stopId).toBeUndefined(); // an address has no board
		// A platform without its parent object: the stop is the first three parts of its ID (§7.3).
		const bare = { ...raw.origin, id: 'de:05711:5500:94:98' };
		const orphan = journeyOf({ ...raw, origin: bare }).legs[0];
		expect(orphan.from.stopId).toBe('de:05711:5500');
		const real = parseJourneys(fixture('trip-hbf-paderborn-dep'))[1].legs[0];
		expect(real.from.stopId).toBe('de:05711:5500');
		expect(real.stops.map((x) => x.stopId)).not.toContain(undefined);
	});

	it('keeps the footpath of a change that EFA sends with the ride', () => {
		const raw = rawLeg({ dep: '10:00', arr: '10:10' });
		const interchange = {
			desc: 'Fussweg',
			type: 100,
			coords: [
				[52.1, 8.6],
				[52.2, 8.7],
				['x', 1]
			]
		};
		const ride = journeyOf({ ...raw, interchange } as never).legs[0];
		expect(ride.transferPath).toEqual([
			[52.1, 8.6],
			[52.2, 8.7]
		]);
		const lone = journeyOf({ ...raw, interchange: { coords: [[52.1, 8.6]] } } as never).legs[0];
		expect(lone.transferPath).toBeUndefined();
		const walk = journeyOf({
			...rawLeg({ dep: '10:00', arr: '10:10', cls: 100 }),
			interchange
		} as never);
		expect(walk.legs[0].transferPath).toBeUndefined();
		const real = parseJourneys(fixture('trip-hbf-paderborn-dep'))[0].legs[0];
		expect(real.transferPath?.length).toBeGreaterThanOrEqual(2);
	});

	it('parses leg notes', () => {
		const raw = rawLeg({ dep: '10:00', arr: '10:10' });
		const l = journeyOf({
			...raw,
			infos: [
				{
					id: 'n1',
					infoLinks: [{ urlText: 'Baustelle', content: '<p>Hi</p>', url: 'https://x.test/' }]
				}
			]
		} as never).legs[0];
		expect(l.notes).toEqual([
			{ id: 'n1', title: 'Baustelle', html: '<p>Hi</p>', url: 'https://x.test/' }
		]);
	});

	it('tolerates odd answers', () => {
		expect(parseJourneys({ journeys: null })).toEqual([]);
		expect(parseJourneys(null)).toEqual([]);
		expect(parseJourneys('<html>')).toEqual([]);
		const good = rawLeg({ dep: '10:00', arr: '10:10' });
		const noOrigin = { ...good, origin: undefined };
		const j = parseJourneys({ journeys: [{ legs: [noOrigin, good] }, { legs: [noOrigin] }, null] });
		expect(j).toHaveLength(1);
		expect(j[0].legs).toHaveLength(1);
	});

	it('parses the recorded fixtures', () => {
		for (const name of ['trip-hbf-jahnplatz', 'trip-hbf-paderborn-dep', 'trip-hbf-paderborn-arr']) {
			const js = parseJourneys(fixture(name));
			expect(js.length).toBeGreaterThan(0);
			for (const j of js) {
				expect(j.legs.length).toBeGreaterThan(0);
				expect(steps(j).length).toBeGreaterThan(0);
			}
		}
		const walk = parseJourneys(fixture('trip-hbf-jahnplatz'))
			.flatMap((j) => j.legs)
			.find((l) => l.kind === 'walk');
		expect(walk?.walkMetres).toBe(470);
	});
});

describe('steps', () => {
	it('merges a same-line continuation', () => {
		const j = journeyOf(
			rawLeg({ line: 'L1', dir: 'A', from: 'X', to: 'Y', dep: '10:00', arr: '10:10' }),
			rawLeg({ cls: 97, line: 'L1', from: 'Y', to: 'Y', dep: '10:10', arr: '10:12' }),
			rawLeg({
				line: 'L1',
				dir: 'A',
				from: 'Y',
				to: 'Z',
				dep: '10:12',
				arr: '10:30',
				arrLive: '10:33'
			})
		);
		const s = steps(j);
		expect(s).toHaveLength(1);
		expect(s[0].from.name).toBe('X');
		expect(s[0].to.name).toBe('Z');
		expect(s[0].to.arrLive).toEqual(new Date('2026-12-20T10:33:00Z'));
		expect(s[0].path).toHaveLength(4);
	});

	it('keeps the stay leg when the line changes', () => {
		const j = journeyOf(
			rawLeg({ line: 'L1', dep: '10:00', arr: '10:10' }),
			rawLeg({ cls: 97, dep: '10:10', arr: '10:12' }),
			rawLeg({ line: 'L2', dep: '10:12', arr: '10:30' })
		);
		expect(steps(j).map((l) => l.kind)).toEqual(['ride', 'stay', 'ride']);
		expect(steps(j).map((l) => l.line)).toEqual(['L1', 'L1', 'L2']);
	});

	it('drops none legs', () => {
		const j = journeyOf(
			rawLeg({ line: 'L1', dep: '10:00', arr: '10:10' }),
			rawLeg({ cls: 98, dep: '10:10', arr: '10:10' }),
			rawLeg({ line: 'L2', dep: '10:12', arr: '10:30' })
		);
		expect(steps(j).map((l) => l.line)).toEqual(['L1', 'L2']);
	});
});

describe('tripParams', () => {
	it('builds Berlin date and time and the trip count', () => {
		const p = tripParams(req({ when: new Date('2026-12-20T11:05:00Z'), mode: 'arr' }));
		expect(p).toMatchObject({
			type_origin: 'any',
			name_origin: 'de:05711:5500',
			type_destination: 'any',
			name_destination: 'de:05774:7131',
			itdDate: '20261220',
			itdTime: '1205',
			itdTripDateTimeDepArr: 'arr',
			calcNumberOfTrips: '5',
			useRealtime: '1'
		});
	});

	it('uses coordinate type for coordinate places', () => {
		const p = tripParams(req({ from: coordPlace(52.0, 8.5, 'Pin') }));
		expect(p.type_origin).toBe('coord');
		expect(p.name_origin).toBe('8.50000:52.00000:WGS84[dd.ddddd]');
	});
});

describe('keepForRequest', () => {
	it('dep: drops trips leaving before when, sorted', () => {
		const js = parseJourneys(fixture('trip-hbf-paderborn-dep'));
		const when = departure(js[1]);
		const kept = keepForRequest(js, req({ when, mode: 'dep' }));
		expect(kept.length).toBe(js.length - 1);
		expect(kept.every((j) => j.legs[0].from.depPlanned!.getTime() >= when.getTime())).toBe(true);
		const deps = kept.map((j) => j.legs[0].from.depPlanned!.getTime());
		expect(deps).toEqual([...deps].sort((a, b) => a - b));
	});

	it('arr: drops trips arriving after when (recorded fixture)', () => {
		const js = parseJourneys(fixture('trip-hbf-paderborn-arr'));
		const when = new Date('2026-12-20T11:00:00Z'); // 12:00 Berlin
		const kept = keepForRequest(js, req({ when, mode: 'arr' }));
		expect(js.some((j) => arrival(j) > when)).toBe(true);
		expect(kept.length).toBeLessThan(js.length);
		expect(kept.every((j) => arrival(j) <= when)).toBe(true);
	});
});

describe('mergeJourneys', () => {
	it('dedupes by journeyKey and sorts by departure', () => {
		const a = journeyOf(rawLeg({ dep: '10:00', arr: '10:10' }));
		const b = journeyOf(rawLeg({ dep: '09:00', arr: '09:10' }));
		const aAgain = journeyOf(rawLeg({ dep: '10:00', arr: '10:10', arrLive: '10:15' }));
		const other = journeyOf(rawLeg({ dep: '10:00', arr: '10:10', line: 'L9' }));
		expect(journeyKey(a)).toBe(journeyKey(aAgain));
		expect(journeyKey(a)).not.toBe(journeyKey(other));
		const merged = mergeJourneys([a, b], [aAgain, other]);
		expect(merged).toHaveLength(3);
		expect(merged[0]).toBe(b);
		expect(merged).toContain(aAgain); // fresher answer replaces
		expect(merged).not.toContain(a);
	});
});

describe('journeyKey', () => {
	const walk = (to: string, metres: number, arrLive?: string) => ({
		...rawLeg({ cls: 100, dep: '10:00', arr: '10:12', from: 'A', to, arrLive }),
		distance: metres
	});

	it('tells walk-only trips apart by where and how far they walk', () => {
		expect(journeyKey(journeyOf(walk('B', 800)))).not.toBe(journeyKey(journeyOf(walk('C', 800))));
		expect(journeyKey(journeyOf(walk('B', 800)))).not.toBe(journeyKey(journeyOf(walk('B', 950))));
	});

	it('tells the same rides with a different walk apart', () => {
		const ride = rawLeg({ line: 'L1', dep: '10:00', arr: '10:20', from: 'A', to: 'B' });
		const toC = {
			...rawLeg({ cls: 100, dep: '10:20', arr: '10:25', from: 'B', to: 'C' }),
			distance: 300
		};
		const toD = {
			...rawLeg({ cls: 100, dep: '10:20', arr: '10:27', from: 'B', to: 'D' }),
			distance: 420
		};
		expect(journeyKey(journeyOf(ride, toC))).not.toBe(journeyKey(journeyOf(ride, toD)));
	});

	it('stays the same when only live times change (refresh)', () => {
		const ride = rawLeg({ line: 'L1', dep: '10:00', arr: '10:20', from: 'A', to: 'B' });
		const late = rawLeg({
			line: 'L1',
			dep: '10:00',
			arr: '10:20',
			from: 'A',
			to: 'B',
			depLive: '10:04',
			arrLive: '10:24'
		});
		const w = {
			...rawLeg({ cls: 100, dep: '10:20', arr: '10:25', from: 'B', to: 'C' }),
			distance: 300
		};
		const wLate = {
			...rawLeg({ cls: 100, dep: '10:20', arr: '10:25', from: 'B', to: 'C', arrLive: '10:29' }),
			distance: 300
		};
		expect(journeyKey(journeyOf(late, wLate))).toBe(journeyKey(journeyOf(ride, w)));
		expect(journeyKey(journeyOf(walk('B', 800, '10:15')))).toBe(
			journeyKey(journeyOf(walk('B', 800)))
		);
	});
});

describe('paging', () => {
	const shown = [
		journeyOf(rawLeg({ dep: '10:00', arr: '10:30', arrLive: '10:35' })),
		journeyOf(rawLeg({ dep: '10:20', arr: '10:50' }))
	];

	it('laterRequest: the last shown planned departure minute (no +1), dep', () => {
		const r = laterRequest(req({ mode: 'arr' }), shown);
		expect(r.mode).toBe('dep');
		expect(r.when).toEqual(new Date('2026-12-20T10:20:00Z'));
	});

	it('replaceShown swaps in fresh versions of shown trips and adds none', () => {
		const fresh = journeyOf(rawLeg({ dep: '10:20', arr: '10:50', arrLive: '10:58' }));
		const stranger = journeyOf(rawLeg({ dep: '10:10', arr: '10:40' }));
		const out = replaceShown(shown, [stranger, fresh]);
		expect(out).toHaveLength(2);
		expect(out[0]).toBe(shown[0]);
		expect(out[1]).toBe(fresh);
		expect(replaceShown(shown, [])).toEqual(shown);
	});

	it('earlierRequest: first shown arrival - 1 min, arr', () => {
		const r = earlierRequest(req({}), shown);
		expect(r.mode).toBe('arr');
		expect(r.when).toEqual(new Date('2026-12-20T10:34:00Z'));
	});

	it('earlier results only include trips departing before the first shown one', () => {
		const r = earlierRequest(req({}), shown);
		const answer = [
			journeyOf(rawLeg({ dep: '09:30', arr: '10:00' })),
			journeyOf(rawLeg({ dep: '09:50', arr: '10:20' })),
			shown[0], // same trip again: arrives live 10:35, too late for the bound
			journeyOf(rawLeg({ dep: '10:05', arr: '10:34' })) // departs after the first shown
		];
		const kept = keepForRequest(answer, r);
		expect(kept).toHaveLength(3);
		const before = onlyBefore(kept, shown[0]);
		expect(before.map((j) => j.legs[0].from.depPlanned!.toISOString())).toEqual([
			'2026-12-20T09:30:00.000Z',
			'2026-12-20T09:50:00.000Z'
		]);
		expect(mergeJourneys(shown, before)).toHaveLength(4);
	});

	it('leave the request alone without shown trips', () => {
		const r = req({});
		expect(laterRequest(r, [])).toBe(r);
		expect(earlierRequest(r, [])).toBe(r);
	});
});

describe('tightChanges', () => {
	const walk = (dep: string, arr: string) => rawLeg({ cls: 100, dep, arr, from: 'B', to: 'C' });

	it('flags the arriving ride when the walk no longer fits (index into steps)', () => {
		const j = journeyOf(
			walk('09:50', '09:55'),
			rawLeg({ line: 'L1', dep: '09:55', arr: '10:00', arrLive: '10:05', from: 'A', to: 'B' }),
			walk('10:05', '10:08'),
			rawLeg({ line: 'L2', dep: '10:10', arr: '10:30', depLive: '10:07', from: 'C', to: 'D' })
		);
		expect(tightChanges(j)).toEqual([1]);
	});

	it('does not flag a reachable change', () => {
		const j = journeyOf(
			rawLeg({ line: 'L1', dep: '09:55', arr: '10:00', arrLive: '10:05', from: 'A', to: 'B' }),
			walk('10:05', '10:08'),
			rawLeg({ line: 'L2', dep: '10:12', arr: '10:30', from: 'C', to: 'D' })
		);
		expect(tightChanges(j)).toEqual([]);
	});

	it('flags a direct change with no walk when the next ride has left', () => {
		const j = journeyOf(
			rawLeg({ line: 'L1', dep: '09:55', arr: '10:00', arrLive: '10:08', from: 'A', to: 'B' }),
			rawLeg({ line: 'L2', dep: '10:05', arr: '10:30', from: 'B', to: 'D' })
		);
		expect(tightChanges(j)).toEqual([0]);
	});

	it('does not flag across a stay', () => {
		const j = journeyOf(
			rawLeg({ line: 'L1', dep: '09:55', arr: '10:00', arrLive: '10:20', from: 'A', to: 'B' }),
			rawLeg({ cls: 97, dep: '10:00', arr: '10:05', from: 'B', to: 'B' }),
			rawLeg({ line: 'L2', dep: '10:05', arr: '10:30', from: 'B', to: 'D' })
		);
		expect(tightChanges(j)).toEqual([]);
	});
});

describe('midnight and DST', () => {
	it('shows an arrival after midnight as the next Berlin day', () => {
		const j = journeyOf(
			rawLeg({ dep: '2026-12-20T22:30:00Z', arr: '2026-12-20T23:20:00Z' }) // 23:30 -> 00:20 Berlin
		);
		expect(dayOffset(departure(j), arrival(j))).toBe(1);
	});

	it('does not add a day for a trip within one Berlin day', () => {
		const j = journeyOf(rawLeg({ dep: '10:00', arr: '10:10' }));
		expect(dayOffset(departure(j), arrival(j))).toBe(0);
	});

	it('gets the real duration across the spring DST switch', () => {
		// 2027-03-28: 02:00 CET jumps to 03:00 CEST. 01:30 CET = 00:30Z, 03:30 CEST = 01:30Z.
		const j = journeyOf(rawLeg({ dep: '2027-03-28T00:30:00Z', arr: '2027-03-28T01:30:00Z' }));
		expect(arrival(j).getTime() - departure(j).getTime()).toBe(3_600_000);
		expect(dayOffset(departure(j), arrival(j))).toBe(0);
	});
});
