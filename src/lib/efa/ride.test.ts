import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRide, rideParams } from './ride';

const data: unknown = JSON.parse(readFileSync('tests/fixtures/stopseq-bielefeld-hbf.json', 'utf8'));
const HBF = 'de:05711:5500:82:82';

describe('parseRide', () => {
	it('parses the stops, the path and the asked stop', () => {
		const r = parseRide(data, HBF);
		expect(r.stops).toHaveLength(11);
		expect(r.stops[0].name).toBe('Hü-Schnathorst, Höchte');
		expect(r.stops[3].depLive?.toISOString()).toBe('2026-12-18T23:13:00.000Z');
		expect(r.path.length).toBeGreaterThan(0);
		expect(r.path[0]).toEqual([52.27332, 8.698996]);
		expect(r.currentIndex).toBe(3);
		expect(r.stops[r.currentIndex].id).toBe(HBF);
	});

	it('falls back to the parent stop and planned time', () => {
		const planned = new Date('2026-12-18T23:13:00Z');
		expect(parseRide(data, 'de:05711:5500:99:99', planned).currentIndex).toBe(3);
		expect(
			parseRide(data, 'de:05711:5500:99:99', new Date('2026-12-18T23:14:00Z')).currentIndex
		).toBe(-1);
	});

	it('gives -1 for an absent stop or none asked', () => {
		expect(parseRide(data, 'de:99999:1:1:1').currentIndex).toBe(-1);
		expect(parseRide(data).currentIndex).toBe(-1);
	});

	it('copes with malformed input', () => {
		const empty = { stops: [], path: [], currentIndex: -1 };
		expect(parseRide(null, HBF)).toEqual(empty);
		expect(parseRide({}, HBF)).toEqual(empty);
		expect(parseRide('<html>', HBF)).toEqual(empty);
		expect(parseRide({ leg: { stopSequence: [null, 1] } }, HBF)).toEqual(empty);
	});
});

describe('rideParams', () => {
	it('uses Berlin date and time', () => {
		expect(
			rideParams({
				lineId: 'owl:31003: :H:6_0',
				stopPointId: HBF,
				tripCode: '216',
				planned: new Date('2026-12-18T23:13:00Z')
			})
		).toEqual({
			line: 'owl:31003: :H:6_0',
			stop: HBF,
			tripCode: '216',
			date: '20261219',
			time: '0013',
			tStOTType: 'all',
			useRealtime: '1'
		});
	});
});
