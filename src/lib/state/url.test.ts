import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../efa/options';
import type { Place, TripRequest } from '../efa/types';
import {
	connectionHash,
	hashQuery,
	parseConnectionHash,
	parseTripHash,
	planHash,
	rideHash,
	stopHash,
	tripHash
} from './url';

const bi: Place = {
	id: 'de:05711:1',
	name: 'Bielefeld Hbf',
	lat: 52.02921,
	lon: 8.53267,
	kind: 'stop'
};
const ko: Place = {
	id: 'de:05315:11101',
	name: 'Köln Hbf & Co',
	lat: 50.94278,
	lon: 6.95871,
	kind: 'stop'
};
const req: TripRequest = {
	from: bi,
	to: ko,
	when: new Date('2026-03-29T00:30:00Z'),
	mode: 'arr',
	options: {
		...DEFAULT_OPTIONS,
		modes: { ...DEFAULT_OPTIONS.modes, bus: false },
		maxChanges: 1,
		stepFree: true
	}
};
const paramsOf = (hash: string) => new URLSearchParams(hash.slice(hash.indexOf('?') + 1));

describe('tripHash', () => {
	it('round-trips places, time, mode and options', () => {
		const hash = tripHash(req);
		expect(hash.startsWith('#/results?')).toBe(true);
		expect(parseTripHash(paramsOf(hash))).toEqual(req);
	});
	it('writes Berlin wall time and omits default options', () => {
		const hash = tripHash({ ...req, options: DEFAULT_OPTIONS });
		const p = paramsOf(hash);
		expect(p.get('t')).toBe('2026-03-29T01:30');
		expect(p.has('o')).toBe(false);
		expect(parseTripHash(p)?.options).toEqual(DEFAULT_OPTIONS);
	});
});

describe('parseTripHash', () => {
	const good = () => paramsOf(tripHash(req));
	it('returns null when anything is missing', () => {
		expect(parseTripHash(new URLSearchParams())).toBeNull();
		for (const key of [
			'f',
			'fn',
			'fla',
			'flo',
			'fk',
			'to',
			'ton',
			'tola',
			'tolo',
			'tok',
			't',
			'm'
		]) {
			const p = good();
			p.delete(key);
			expect(parseTripHash(p), key).toBeNull();
		}
	});
	it('returns null for invalid values', () => {
		const bad: [string, string][] = [
			['fla', 'abc'],
			['flo', ''],
			['tola', '91'],
			['fk', 'castle'],
			['t', '2026-02-30T10:00'],
			['t', '2026-01-01T25:00'],
			['t', 'tomorrow'],
			['m', 'now']
		];
		for (const [k, v] of bad) {
			const p = good();
			p.set(k, v);
			expect(parseTripHash(p), `${k}=${v}`).toBeNull();
		}
	});
	it('falls back to default options for a garbled o', () => {
		const p = good();
		p.set('o', 'zzz');
		expect(parseTripHash(p)?.options).toEqual(DEFAULT_OPTIONS);
	});
});

describe('hashQuery', () => {
	it('reads the query of a hash route, keeping encoded & and +', () => {
		const q = hashQuery(tripHash(req));
		expect(parseTripHash(q)).toEqual(req);
		expect(q.get('ton')).toBe('Köln Hbf & Co');
		expect(hashQuery('#/results?a=1%2B2').get('a')).toBe('1+2');
	});
	it('is empty without a query', () => {
		expect([...hashQuery('#/results')]).toEqual([]);
		expect([...hashQuery('')]).toEqual([]);
	});
});

describe('other hashes', () => {
	it('planHash carries the same trip to the Plan route', () => {
		const hash = planHash(req);
		expect(hash.startsWith('#/?')).toBe(true);
		expect(parseTripHash(hashQuery(hash))).toEqual(req);
	});
	it('connectionHash adds the journey key', () => {
		const key = '2026-03-29T00:30:00.000Z|RE6@Bielefeld Hbf';
		const hash = connectionHash(req, key);
		expect(hash.startsWith('#/connection?')).toBe(true);
		const p = paramsOf(hash);
		expect(p.get('k')).toBe(key);
		expect(parseTripHash(p)).toEqual(req);
	});
	it('stopHash encodes id and name', () => {
		const p = paramsOf(stopHash('de:05711:1', 'Jahnplatz & Co'));
		expect(p.get('s')).toBe('de:05711:1');
		expect(p.get('sn')).toBe('Jahnplatz & Co');
	});
	it('rideHash carries the vehicle and the planned time in UTC', () => {
		const planned = new Date('2026-12-18T09:15:00Z');
		const hash = rideHash({
			lineId: 'ddb:92E06: :H',
			stopPointId: 'de:05711:1:2',
			tripCode: '123',
			planned
		});
		expect(hash.startsWith('#/ride?')).toBe(true);
		const p = paramsOf(hash);
		expect(p.get('line')).toBe('ddb:92E06: :H');
		expect(p.get('stop')).toBe('de:05711:1:2');
		expect(p.get('tc')).toBe('123');
		expect(p.get('p')).toBe('2026-12-18T09:15:00.000Z');
	});
});

describe('parseConnectionHash', () => {
	const key = '2026-03-29T00:30:00.000Z|RE6@Bielefeld Hbf>~A>B/120';
	it('round-trips the trip and the journey key', () => {
		expect(parseConnectionHash(hashQuery(connectionHash(req, key)))).toEqual({ req, key });
	});
	it('returns null without a key, with an empty or oversized key, or a bad trip', () => {
		const p = () => hashQuery(connectionHash(req, key));
		const without = p();
		without.delete('k');
		expect(parseConnectionHash(without)).toBeNull();
		const empty = p();
		empty.set('k', '');
		expect(parseConnectionHash(empty)).toBeNull();
		const huge = p();
		huge.set('k', 'x'.repeat(2001));
		expect(parseConnectionHash(huge)).toBeNull();
		const badTrip = p();
		badTrip.set('t', '2026-02-30T10:00');
		expect(parseConnectionHash(badTrip)).toBeNull();
		expect(parseConnectionHash(new URLSearchParams('k=x'))).toBeNull();
	});
	it('never throws, whatever it gets', () => {
		const odd = {
			get: () => {
				throw new Error('boom');
			}
		} as unknown as URLSearchParams;
		expect(parseConnectionHash(odd)).toBeNull();
	});
});

describe('stop and ride hashes', () => {
	it('round-trips a stop', async () => {
		const { stopHash, parseStopHash, hashQuery } = await import('./url');
		const h = stopHash('de:05711:5500', 'Bielefeld Hbf');
		expect(parseStopHash(hashQuery(h))).toEqual({ id: 'de:05711:5500', name: 'Bielefeld Hbf' });
		expect(parseStopHash(new URLSearchParams('s=x'))).toBeNull();
	});
	it('round-trips a ride and rejects bad times', async () => {
		const { rideHash, parseRideHash, hashQuery } = await import('./url');
		const planned = new Date('2026-12-18T23:13:00Z');
		const h = rideHash({
			lineId: 'a',
			stopPointId: 'b',
			tripCode: '1',
			planned,
			line: 'S1',
			productClass: 3
		});
		expect(parseRideHash(hashQuery(h))).toEqual({
			lineId: 'a',
			stopPointId: 'b',
			tripCode: '1',
			planned,
			line: 'S1',
			productClass: 3
		});
		expect(parseRideHash(new URLSearchParams('line=a&stop=b&tc=1&p=nope'))).toBeNull();
	});
});
