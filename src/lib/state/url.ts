import { decodeOptions, encodeOptions } from '../efa/options';
import { berlinParts, fromBerlin } from '../efa/time';
import type { Place, TripRequest } from '../efa/types';

const KINDS: readonly Place['kind'][] = ['stop', 'address', 'poi', 'street', 'coord', 'other'];

function putPlace(p: URLSearchParams, prefix: string, place: Place): void {
	p.set(prefix, place.id);
	p.set(`${prefix}n`, place.name);
	p.set(`${prefix}la`, String(place.lat));
	p.set(`${prefix}lo`, String(place.lon));
	p.set(`${prefix}k`, place.kind);
}

function getPlace(p: URLSearchParams, prefix: string): Place | null {
	const id = p.get(prefix);
	const name = p.get(`${prefix}n`);
	const la = p.get(`${prefix}la`);
	const lo = p.get(`${prefix}lo`);
	const kind = p.get(`${prefix}k`);
	if (!id || name === null || !la || !lo || !kind) return null;
	const lat = Number(la);
	const lon = Number(lo);
	if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
		return null;
	}
	if (!KINDS.includes(kind as Place['kind'])) return null;
	return { id, name, lat, lon, kind: kind as Place['kind'] };
}

function tripParams(req: TripRequest): URLSearchParams {
	const p = new URLSearchParams();
	putPlace(p, 'f', req.from);
	putPlace(p, 'to', req.to);
	const { ymd, hm } = berlinParts(req.when);
	p.set('t', `${ymd}T${hm}`);
	p.set('m', req.mode);
	const o = encodeOptions(req.options);
	if (o) p.set('o', o);
	return p;
}

const TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function parseWhen(s: string | null): Date | null {
	const m = s === null ? null : TIME.exec(s);
	if (!m) return null;
	const [y, mo, d, h, mi] = m.slice(1).map(Number);
	const check = new Date(Date.UTC(y, mo - 1, d, h, mi));
	if (
		check.getUTCFullYear() !== y ||
		check.getUTCMonth() !== mo - 1 ||
		check.getUTCDate() !== d ||
		h > 23 ||
		mi > 59
	) {
		return null;
	}
	return fromBerlin(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}`);
}

export function tripHash(req: TripRequest): string {
	return `#/results?${tripParams(req)}`;
}

/** The trip request in a hash's query, or null if anything is missing or invalid. Never throws. */
export function parseTripHash(params: URLSearchParams): TripRequest | null {
	try {
		const from = getPlace(params, 'f');
		const to = getPlace(params, 'to');
		const when = parseWhen(params.get('t'));
		const mode = params.get('m');
		if (!from || !to || !when || (mode !== 'dep' && mode !== 'arr')) return null;
		return { from, to, when, mode, options: decodeOptions(params.get('o') ?? '') };
	} catch {
		return null;
	}
}

/** The same trip on the Plan route (#/?…): Plan fills its fields from it ("Change search"). */
export function planHash(req: TripRequest): string {
	return `#/?${tripParams(req)}`;
}

/**
 * The query part of a hash route ("#/results?a=1" → a=1). Read it from location.hash: on the
 * first load SvelteKit's page.url has the hash percent-decoded, which breaks an encoded & or +.
 */
export function hashQuery(hash: string): URLSearchParams {
	const at = hash.indexOf('?');
	return new URLSearchParams(at < 0 ? '' : hash.slice(at + 1));
}

export function connectionHash(req: TripRequest, key: string): string {
	const p = tripParams(req);
	p.set('k', key);
	return `#/connection?${p}`;
}

const MAX_KEY = 2000;

/** The trip and journey key in a #/connection query, or null if anything is invalid. Never throws. */
export function parseConnectionHash(
	params: URLSearchParams
): { req: TripRequest; key: string } | null {
	try {
		const key = params.get('k');
		if (!key || key.length > MAX_KEY) return null;
		const req = parseTripHash(params);
		return req ? { req, key } : null;
	} catch {
		return null;
	}
}

export function stopHash(stopId: string, name: string): string {
	return `#/departures?${new URLSearchParams({ s: stopId, sn: name })}`;
}

export function rideHash(src: {
	lineId: string;
	stopPointId: string;
	tripCode: string;
	planned: Date;
	/** Display only: the line's name and class, for the ride header. */
	line?: string;
	productClass?: number;
}): string {
	const p = new URLSearchParams({
		line: src.lineId,
		stop: src.stopPointId,
		tc: src.tripCode,
		p: src.planned.toISOString()
	});
	if (src.line) p.set('ln', src.line);
	if (src.productClass !== undefined && src.productClass >= 0)
		p.set('pc', String(src.productClass));
	return `#/ride?${p}`;
}

const MAX_FIELD = 200;

/** The stop in a #/departures query, or null. Never throws. */
export function parseStopHash(params: URLSearchParams): { id: string; name: string } | null {
	const id = params.get('s');
	const name = params.get('sn');
	if (!id || id.length > MAX_FIELD || name === null || name.length > MAX_FIELD) return null;
	return { id, name };
}

/** The vehicle in a #/ride query, or null. Never throws. */
export function parseRideHash(params: URLSearchParams): {
	lineId: string;
	stopPointId: string;
	tripCode: string;
	planned: Date;
	line: string;
	productClass: number;
} | null {
	const lineId = params.get('line');
	const stopPointId = params.get('stop');
	const tripCode = params.get('tc');
	const p = params.get('p');
	if (!lineId || !stopPointId || !tripCode || !p) return null;
	if ([lineId, stopPointId, tripCode].some((v) => v.length > MAX_FIELD)) return null;
	const planned = new Date(p);
	if (Number.isNaN(planned.getTime())) return null;
	const ln = params.get('ln') ?? '';
	const pc = Number(params.get('pc') ?? -1);
	return {
		lineId,
		stopPointId,
		tripCode,
		planned,
		line: ln.length > 40 ? '' : ln,
		productClass: Number.isInteger(pc) && pc >= 0 && pc < 100 ? pc : -1
	};
}
