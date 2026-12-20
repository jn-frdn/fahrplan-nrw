import type { NearbyStop, Place } from './types';

export const COORD_SUFFIX = ':WGS84[dd.ddddd]';
const CLOSE_QUALITY = 30; // matches this close to the best one are ranked by distance
const MAX_PLACES = 8;

export function coordPlace(lat: number, lon: number, name: string): Place {
	return {
		id: `${lon.toFixed(5)}:${lat.toFixed(5)}${COORD_SUFFIX}`,
		name,
		lat,
		lon,
		kind: 'coord'
	};
}

/** 'de:05711:5500:72:74' (a platform) -> 'de:05711:5500' (the stop). */
export function parentStop(id: string): string {
	const parts = id.split(':');
	return parts.length > 3 && /^[A-Za-z]+$/.test(parts[0]) ? parts.slice(0, 3).join(':') : id;
}

export function efaType(p: Place): 'coord' | 'any' {
	return p.id.endsWith(COORD_SUFFIX) ? 'coord' : 'any';
}

/** Rough distance in km (equirectangular; fine for ranking nearby places). */
export function kmBetween(
	a: { lat: number; lon: number },
	b: { lat: number; lon: number }
): number {
	const rad = Math.PI / 180;
	const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
	const y = (b.lat - a.lat) * rad;
	return 6371 * Math.hypot(x, y);
}

function kindOf(type: unknown): Place['kind'] {
	switch (type) {
		case 'stop':
		case 'platform':
			return 'stop';
		case 'address':
		case 'singlehouse':
			return 'address';
		case 'poi':
			return 'poi';
		case 'street':
			return 'street';
		default:
			return 'other';
	}
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function text(v: unknown): string | null {
	return typeof v === 'string' || typeof v === 'number' ? String(v) : null;
}

function coordOf(v: unknown): [number, number] | null {
	if (!Array.isArray(v) || v.length < 2) return null;
	const lat = Number(v[0]);
	const lon = Number(v[1]);
	return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
}

/** Places from a stop finder answer: good matches first, nearby ones among equals. */
export function parsePlaces(data: unknown, near?: { lat: number; lon: number }): Place[] {
	const locations = isRecord(data) && Array.isArray(data.locations) ? data.locations : [];
	const found: { quality: number; place: Place }[] = [];
	const seen = new Set<string>();
	for (const loc of locations) {
		if (!isRecord(loc)) continue;
		const coord = coordOf(loc.coord);
		const id = text(loc.id);
		const name = text(loc.name);
		if (!coord || id === null || name === null || seen.has(id)) continue;
		seen.add(id);
		const quality = Number(loc.matchQuality) || 0;
		found.push({
			quality,
			place: { id, name, lat: coord[0], lon: coord[1], kind: kindOf(loc.type) }
		});
	}
	if (!found.length) return [];
	const best = Math.max(...found.map((f) => f.quality));
	const rank = (f: { quality: number; place: Place }): [number, number, number] => [
		f.quality < best - CLOSE_QUALITY ? 1 : 0,
		near ? kmBetween(near, f.place) : 0,
		-f.quality
	];
	return found
		.map((f) => ({ f, k: rank(f) }))
		.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2])
		.slice(0, MAX_PLACES)
		.map((x) => x.f.place);
}

/** The stops the planner assigns to a coordinate, closest first. */
export function parseNearby(data: unknown): NearbyStop[] {
	const locations = isRecord(data) && Array.isArray(data.locations) ? data.locations : [];
	const first: unknown = locations[0];
	const stops =
		isRecord(first) && Array.isArray(first.assignedStops) ? (first.assignedStops as unknown[]) : [];
	const found: NearbyStop[] = [];
	for (const s of stops) {
		if (!isRecord(s)) continue;
		const coord = coordOf(s.coord);
		const id = text(s.id);
		const name = text(s.name);
		const metres = Number(s.distance);
		if (!coord || id === null || name === null || !Number.isFinite(metres)) continue;
		found.push({
			place: { id, name, lat: coord[0], lon: coord[1], kind: 'stop' },
			metres: Math.round(metres),
			walkMinutes: Math.max(0, Math.round(Number(s.duration) || 0))
		});
	}
	return found.sort((a, b) => a.metres - b.metres);
}
