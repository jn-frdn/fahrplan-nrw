// The map's style: the Protomaps basemap (tiles from our own server, glyphs and sprites as the
// app's own static files) plus the route on top. Loaded only with the map (see MapView), so
// @protomaps/basemaps stays out of the app's initial JavaScript. Tile URLs carry no user data.
import { layers, namedFlavor } from '@protomaps/basemaps';
import type { Feature } from 'geojson';
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Locale } from '../i18n/locales';

export const TILES_URL =
	import.meta.env.PUBLIC_TILES_URL || 'https://fahrplan-tiles.01j.uk/nrw.json';

/** PUBLIC_PHASE=1 (the public build): no request carries credentials. */
const PUBLIC_PHASE = import.meta.env.PUBLIC_PHASE === '1';

/** The only host that gets credentials (a login cookie, while the site sits behind a login). */
const TILES_HOST = 'fahrplan-tiles.01j.uk';

/** OpenStreetMap credit (required by the ODbL) and Protomaps (basemap), shown on the map. */
export const ATTRIBUTION =
	'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a> · <a href="https://protomaps.com" target="_blank" rel="noopener noreferrer">Protomaps</a>';

export interface MapLine {
	/** [lat, lon] pairs, as in Leg.path. */
	path: [number, number][];
	colour: string;
	dashed: boolean;
}

export interface MapMarker {
	lat: number;
	lon: number;
	kind: 'start' | 'end' | 'change' | 'you' | 'stop';
	label?: string;
}

/** Colours of the route layers, read from the app's CSS tokens (light or dark). */
export interface RouteColours {
	casing: string;
	start: string;
	end: string;
	change: string;
	stop: string;
	you: string;
	outline: string;
	text: string;
	halo: string;
}

/**
 * The basemap in light or dark with place names in the UI language (MapLibre shapes Arabic
 * itself). MapLibre needs absolute sprite URLs, so same-origin paths get the page's origin.
 */
export function mapStyle(
	scheme: 'light' | 'dark',
	locale: Locale,
	origin: string = globalThis.location?.origin ?? ''
): StyleSpecification {
	return {
		version: 8,
		glyphs: `${origin}/map/fonts/{fontstack}/{range}.pbf`,
		sprite: `${origin}/map/sprites/v4/${scheme}`,
		sources: { protomaps: { type: 'vector', url: TILES_URL } },
		layers: layers('protomaps', namedFlavor(scheme), { lang: locale })
	};
}

/** MapLibre's transformRequest: credentials for the tile server, nothing for anyone else. */
export function requestFor(
	url: string,
	publicPhase = PUBLIC_PHASE
): { url: string; credentials?: 'include' } {
	if (publicPhase) return { url };
	let host = '';
	try {
		host = new URL(url).hostname;
	} catch {
		// not an absolute URL: same origin, no credentials needed
	}
	return host === TILES_HOST ? { url, credentials: 'include' } : { url };
}

const lonLat = ([lat, lon]: [number, number]): [number, number] => [lon, lat];

const SIZE: Record<MapMarker['kind'], number> = { start: 7, end: 7, you: 7, change: 5.5, stop: 3 };

/** The style with the route's lines, markers and marker labels drawn over the basemap. */
export function withRoute(
	style: StyleSpecification,
	lines: MapLine[],
	markers: MapMarker[],
	c: RouteColours
): StyleSpecification {
	const lineFeatures: Feature[] = lines
		.filter((l) => l.path.length >= 2)
		.map((l) => ({
			type: 'Feature',
			properties: { colour: l.colour, dashed: l.dashed },
			geometry: { type: 'LineString', coordinates: l.path.map(lonLat) }
		}));
	const pointFeatures: Feature[] = markers.map((m) => ({
		type: 'Feature',
		properties: { kind: m.kind, label: m.label ?? '' },
		geometry: { type: 'Point', coordinates: [m.lon, m.lat] }
	}));
	/** A value per marker kind (data-driven paint). */
	const byKind = (values: Record<MapMarker['kind'], string | number>): ExpressionSpecification =>
		[
			'match',
			['get', 'kind'],
			...Object.entries(values).flat(),
			values.stop
		] as unknown as ExpressionSpecification;
	const route: LayerSpecification[] = [
		{
			id: 'route-casing',
			type: 'line',
			source: 'route-lines',
			layout: { 'line-cap': 'round', 'line-join': 'round' },
			paint: { 'line-color': c.casing, 'line-width': 8 }
		},
		{
			id: 'route-solid',
			type: 'line',
			source: 'route-lines',
			filter: ['!', ['get', 'dashed']],
			layout: { 'line-cap': 'round', 'line-join': 'round' },
			paint: { 'line-color': ['get', 'colour'], 'line-width': 5 }
		},
		{
			id: 'route-dashed',
			type: 'line',
			source: 'route-lines',
			filter: ['get', 'dashed'],
			layout: { 'line-join': 'round' },
			paint: { 'line-color': ['get', 'colour'], 'line-width': 4, 'line-dasharray': [1, 1.2] }
		},
		{
			id: 'route-points',
			type: 'circle',
			source: 'route-points',
			paint: {
				'circle-radius': byKind(SIZE),
				'circle-color': byKind({
					start: c.start,
					end: c.end,
					you: c.you,
					change: c.change,
					stop: c.stop
				}),
				'circle-stroke-color': c.outline,
				'circle-stroke-width': byKind({ start: 2, end: 2, you: 3, change: 2, stop: 1.5 })
			}
		},
		{
			id: 'route-labels',
			type: 'symbol',
			source: 'route-points',
			filter: ['!=', ['get', 'label'], ''],
			layout: {
				'text-field': ['get', 'label'],
				'text-font': ['Noto Sans Medium'],
				'text-size': 13,
				'text-anchor': 'top',
				'text-offset': [0, 0.8],
				'text-optional': true
			},
			paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 }
		}
	];
	return {
		...style,
		sources: {
			...style.sources,
			'route-lines': {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: lineFeatures }
			},
			'route-points': {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: pointFeatures }
			}
		},
		layers: [...style.layers, ...route]
	};
}

/** [[west, south], [east, north]] around every line point and marker, or null if there are none. */
export function boundsOf(
	lines: MapLine[],
	markers: MapMarker[]
): [[number, number], [number, number]] | null {
	const pts = [
		...lines.flatMap((l) => l.path),
		...markers.map((m): [number, number] => [m.lat, m.lon])
	];
	if (pts.length === 0) return null;
	const lats = pts.map((p) => p[0]);
	const lons = pts.map((p) => p[1]);
	return [
		[Math.min(...lons), Math.min(...lats)],
		[Math.max(...lons), Math.max(...lats)]
	];
}
