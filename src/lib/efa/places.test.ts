import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { coordPlace, efaType, kmBetween, parentStop, parseNearby, parsePlaces } from './places';

const fixture = (name: string): unknown =>
	JSON.parse(
		readFileSync(new URL(`../../../tests/fixtures/${name}.json`, import.meta.url), 'utf8')
	);

const loc = (id: string, quality: number, lat: number, lon: number, type = 'stop') => ({
	id,
	name: id,
	coord: [lat, lon],
	type,
	matchQuality: quality
});

describe('parsePlaces', () => {
	it('parses the recorded stop finder answer', () => {
		const places = parsePlaces(fixture('stopfinder-jahnplatz'));
		expect(places[0].name).toBe('Bielefeld, Jahnplatz');
		expect(places[0].kind).toBe('stop');
	});

	it('ranks near matches first within the 30-point window only', () => {
		const data = {
			locations: [
				loc('far', 950, 51.0, 7.0),
				loc('near', 940, 52.0, 8.5),
				loc('weak-but-closest', 800, 52.0, 8.5)
			]
		};
		const ids = parsePlaces(data, { lat: 52.0, lon: 8.5 }).map((p) => p.id);
		expect(ids).toEqual(['near', 'far', 'weak-but-closest']);
	});

	it('without a reference point, orders by quality', () => {
		const data = { locations: [loc('b', 900, 1, 1), loc('a', 950, 2, 2)] };
		expect(parsePlaces(data).map((p) => p.id)).toEqual(['a', 'b']);
	});

	it('drops duplicate ids and entries without coord', () => {
		const data = {
			locations: [
				loc('x', 900, 1, 1),
				loc('x', 800, 2, 2),
				{ id: 'nocoord', name: 'n', type: 'stop', matchQuality: 999 }
			]
		};
		expect(parsePlaces(data).map((p) => p.id)).toEqual(['x']);
	});

	it('returns at most 8', () => {
		const data = { locations: Array.from({ length: 12 }, (_, i) => loc(`p${i}`, 900, i, i)) };
		expect(parsePlaces(data)).toHaveLength(8);
	});

	it('maps EFA types to kinds', () => {
		const types = ['stop', 'platform', 'address', 'singlehouse', 'poi', 'street', 'locality'];
		const data = { locations: types.map((t, i) => loc(t, 900 - i, 1, 1, t)) };
		expect(parsePlaces(data).map((p) => p.kind)).toEqual([
			'stop',
			'stop',
			'address',
			'address',
			'poi',
			'street',
			'other'
		]);
	});

	it('returns [] for odd answers', () => {
		expect(parsePlaces({ locations: null })).toEqual([]);
		expect(parsePlaces('<html>')).toEqual([]);
		expect(parsePlaces(null)).toEqual([]);
		expect(parsePlaces({ locations: [null, 3, 'x'] })).toEqual([]);
	});
});

describe('parseNearby', () => {
	it('parses the recorded coordinate answer, closest first', () => {
		const stops = parseNearby(fixture('coord-bielefeld'));
		expect(stops.length).toBeGreaterThan(0);
		const metres = stops.map((s) => s.metres);
		expect(metres).toEqual([...metres].sort((a, b) => a - b));
		for (const s of stops) {
			expect(s.walkMinutes).toBeGreaterThanOrEqual(0);
			expect(s.place.kind).toBe('stop');
		}
	});

	it('returns [] for odd answers', () => {
		expect(parseNearby({ locations: [] })).toEqual([]);
		expect(parseNearby('<html>')).toEqual([]);
		expect(parseNearby({ locations: [{ assignedStops: null }] })).toEqual([]);
	});
});

describe('ids', () => {
	it('parentStop', () => {
		expect(parentStop('de:05711:5500:83:84')).toBe('de:05711:5500');
		expect(parentStop('de:05711:5500')).toBe('de:05711:5500');
		expect(parentStop('23005500')).toBe('23005500');
	});

	it('coordPlace and efaType', () => {
		const p = coordPlace(52.02931, 8.53251, 'My location');
		expect(p.id).toBe('8.53251:52.02931:WGS84[dd.ddddd]');
		expect(p.kind).toBe('coord');
		expect(efaType(p)).toBe('coord');
		expect(efaType({ ...p, id: 'de:05711:5500', kind: 'stop' })).toBe('any');
	});

	it('kmBetween', () => {
		expect(kmBetween({ lat: 52, lon: 8 }, { lat: 52, lon: 8 })).toBe(0);
		expect(kmBetween({ lat: 52, lon: 8 }, { lat: 53, lon: 8 })).toBeCloseTo(111.2, 0);
	});
});
