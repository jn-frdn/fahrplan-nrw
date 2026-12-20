import type { FeatureCollection } from 'geojson';
import { describe, expect, it } from 'vitest';
import { ATTRIBUTION, boundsOf, mapStyle, requestFor, TILES_URL, withRoute } from './style';

const ORIGIN = 'https://fahrplan.01j.uk';
const COLOURS = {
	casing: '#ffffff',
	start: '#1d5fbf',
	end: '#15181d',
	change: '#ffffff',
	stop: '#ffffff',
	you: '#1d5fbf',
	outline: '#15181d',
	text: '#15181d',
	halo: '#ffffff'
};

describe('mapStyle', () => {
	it('uses the tile server, same-origin glyphs and the light or dark sprite', () => {
		const light = mapStyle('light', 'de', ORIGIN);
		expect(TILES_URL).toBe('https://fahrplan-tiles.01j.uk/nrw.json');
		expect(light.sources.protomaps).toMatchObject({ type: 'vector', url: TILES_URL });
		expect(light.glyphs).toBe(`${ORIGIN}/map/fonts/{fontstack}/{range}.pbf`);
		expect(light.sprite).toBe(`${ORIGIN}/map/sprites/v4/light`);
		expect(mapStyle('dark', 'de', ORIGIN).sprite).toBe(`${ORIGIN}/map/sprites/v4/dark`);
		expect(light.layers.length).toBeGreaterThan(20);
	});

	it('labels places in the UI language, Arabic included', () => {
		expect(JSON.stringify(mapStyle('light', 'ar', ORIGIN).layers)).toContain('name:ar');
		expect(JSON.stringify(mapStyle('light', 'uk', ORIGIN).layers)).toContain('name:uk');
		expect(JSON.stringify(mapStyle('light', 'uk', ORIGIN).layers)).not.toContain('name:ar');
	});

	it('only asks for fonts the fetched assets have', () => {
		// Devanagari is used only for names in that script (none in NRW): not fetched.
		const fonts = new Set(
			JSON.stringify(mapStyle('dark', 'tr', ORIGIN).layers)
				.match(/Noto Sans [A-Za-z ]+/g)
				?.filter((f) => !f.includes('Devanagari'))
		);
		expect(fonts.size).toBeGreaterThan(0);
		for (const f of fonts)
			expect(['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic']).toContain(f);
	});
});

describe('requestFor', () => {
	it('sends credentials to the tile server only', () => {
		expect(requestFor('https://fahrplan-tiles.01j.uk/nrw/7/67/43.mvt')).toEqual({
			url: 'https://fahrplan-tiles.01j.uk/nrw/7/67/43.mvt',
			credentials: 'include'
		});
		for (const url of [
			`${ORIGIN}/map/fonts/Noto%20Sans%20Regular/0-255.pbf`,
			'https://fahrplan-tiles.01j.uk.example.test/x',
			'https://example.test/?u=fahrplan-tiles.01j.uk',
			'not a url'
		]) {
			expect(requestFor(url)).toEqual({ url });
		}
	});
});

describe('requestFor in the public phase', () => {
	it('never sends credentials', () => {
		expect(requestFor('https://fahrplan-tiles.01j.uk/nrw/7/67/43.mvt', true)).toEqual({
			url: 'https://fahrplan-tiles.01j.uk/nrw/7/67/43.mvt'
		});
	});
});

describe('withRoute', () => {
	const lines = [
		{
			path: [
				[52.03, 8.53],
				[51.71, 8.74]
			] as [number, number][],
			colour: '#a1233a',
			dashed: false
		},
		{
			path: [
				[51.71, 8.74],
				[51.72, 8.75]
			] as [number, number][],
			colour: '#59616d',
			dashed: true
		}
	];
	const markers = [
		{ lat: 52.03, lon: 8.53, kind: 'start' as const, label: 'Bielefeld Hbf' },
		{ lat: 51.72, lon: 8.75, kind: 'end' as const }
	];

	it('adds the route over the basemap, in GeoJSON lon/lat order, credits included', () => {
		const base = mapStyle('light', 'en', ORIGIN);
		const style = withRoute(base, lines, markers, COLOURS);
		expect(style.layers.slice(0, base.layers.length)).toEqual(base.layers);
		const ids = style.layers.slice(base.layers.length).map((l) => l.id);
		expect(ids).toEqual([
			'route-casing',
			'route-solid',
			'route-dashed',
			'route-points',
			'route-labels'
		]);
		const src = style.sources['route-lines'] as { data: FeatureCollection };
		expect(src.data.features[0].geometry).toEqual({
			type: 'LineString',
			coordinates: [
				[8.53, 52.03],
				[8.74, 51.71]
			]
		});
		expect(src.data.features.map((f) => f.properties)).toEqual([
			{ colour: '#a1233a', dashed: false },
			{ colour: '#59616d', dashed: true }
		]);
		const points = style.sources['route-points'] as { data: FeatureCollection };
		expect(points.data.features.map((f) => f.properties)).toEqual([
			{ kind: 'start', label: 'Bielefeld Hbf' },
			{ kind: 'end', label: '' }
		]);
		expect(ATTRIBUTION).toContain('OpenStreetMap');
		expect(ATTRIBUTION).toContain('Protomaps');
	});

	it('skips lines with fewer than two points', () => {
		const style = withRoute(
			mapStyle('light', 'en', ORIGIN),
			[{ path: [[52, 8]], colour: '#000', dashed: false }],
			[],
			COLOURS
		);
		const src = style.sources['route-lines'] as { data: FeatureCollection };
		expect(src.data.features).toEqual([]);
	});
});

describe('boundsOf', () => {
	it('is the box around every line point and marker as [west, south], [east, north]', () => {
		expect(
			boundsOf(
				[
					{
						path: [
							[52.03, 8.53],
							[51.71, 8.74]
						],
						colour: '#000',
						dashed: false
					}
				],
				[{ lat: 51.9, lon: 8.9, kind: 'you' }]
			)
		).toEqual([
			[8.53, 51.71],
			[8.9, 52.03]
		]);
		expect(boundsOf([], [])).toBeNull();
	});
});
