import { parseNotes } from './notes';
import { optionsToParams } from './options';
import { efaType, parentStop } from './places';
import { berlinParts, parseEfaTime } from './time';
import type { Journey, Leg, Note, Stop, TripRequest } from './types';

const MINUTE = 60_000;
const STAY_ON_BOARD = new Set([97]); // "nicht umsteigen": the vehicle continues as another line
const NO_MOVE = new Set([98]); // guaranteed connection, no movement
const WALK = new Set([99, 100, 105]);

type Raw = Record<string, unknown>;

function obj(v: unknown): Raw | null {
	return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null;
}

function text(v: unknown): string {
	return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

function kindOf(productClass: unknown): Leg['kind'] {
	if (typeof productClass === 'number') {
		if (STAY_ON_BOARD.has(productClass)) return 'stay';
		if (NO_MOVE.has(productClass)) return 'none';
		if (WALK.has(productClass)) return 'walk';
	}
	return 'ride';
}

/** Whether a leg or stop says it is cancelled (isCancelled, realtimeStatus). */
export function isCancelled(...parts: unknown[]): boolean {
	for (const part of parts) {
		const p = obj(part);
		if (!p) continue;
		const status = Array.isArray(p.realtimeStatus) ? p.realtimeStatus : [];
		if (p.isCancelled === true || status.some((s) => text(s).toUpperCase().includes('CANCEL'))) {
			return true;
		}
	}
	return false;
}

/**
 * A stop's own ID, or a platform's parent stop ID: what a departures board asks for. Without a
 * parent stop object, a platform's stop is the first three parts of its ID (spec §7.3).
 */
function boardId(raw: Raw): string | undefined {
	if (raw.type === 'stop') return text(raw.id) || undefined;
	if (raw.type !== 'platform') return undefined;
	const parent = obj(raw.parent);
	const fromParent = parent?.type === 'stop' ? text(parent.id) : '';
	return fromParent || parentStop(text(raw.id)) || undefined;
}

export function parseStop(raw: Raw): Stop {
	const stop: Stop = {
		id: text(raw.id),
		name: text(raw.name),
		platform: raw.type === 'platform' ? text(raw.disassembledName) : '',
		cancelled: isCancelled(raw)
	};
	const stopId = boardId(raw);
	if (stopId) stop.stopId = stopId;
	const coord = raw.coord;
	if (Array.isArray(coord) && coord.length >= 2) {
		const [lat, lon] = [Number(coord[0]), Number(coord[1])];
		if (Number.isFinite(lat) && Number.isFinite(lon)) {
			stop.lat = lat;
			stop.lon = lon;
		}
	}
	const times = {
		arrPlanned: parseEfaTime(raw.arrivalTimePlanned),
		arrLive: parseEfaTime(raw.arrivalTimeEstimated),
		depPlanned: parseEfaTime(raw.departureTimePlanned),
		depLive: parseEfaTime(raw.departureTimeEstimated)
	};
	for (const [key, value] of Object.entries(times)) {
		if (value) stop[key as 'arrPlanned' | 'arrLive' | 'depPlanned' | 'depLive'] = value;
	}
	return stop;
}

export function parsePath(coords: unknown): [number, number][] {
	if (!Array.isArray(coords)) return [];
	const path: [number, number][] = [];
	for (const c of coords) {
		if (Array.isArray(c) && c.length >= 2) {
			const [lat, lon] = [Number(c[0]), Number(c[1])];
			if (Number.isFinite(lat) && Number.isFinite(lon)) path.push([lat, lon]);
		}
	}
	return path;
}

function parseLeg(raw: unknown): Leg | null {
	const leg = obj(raw);
	const origin = obj(leg?.origin);
	const dest = obj(leg?.destination);
	if (!leg || !origin || !dest) return null;
	const transport = obj(leg.transportation) ?? {};
	const product = obj(transport.product) ?? {};
	const from = parseStop(origin);
	const to = parseStop(dest);
	if (!from.depPlanned || !to.arrPlanned) return null;
	const kind = kindOf(product.class);
	const stops = Array.isArray(leg.stopSequence)
		? leg.stopSequence.flatMap((s) => {
				const r = obj(s);
				return r ? [parseStop(r)] : [];
			})
		: [];
	const result: Leg = {
		kind,
		mode: text(product.name),
		productClass: typeof product.class === 'number' ? product.class : -1,
		line: text(transport.disassembledName) || text(transport.number),
		lineId: text(transport.id),
		tripCode: text(obj(transport.properties)?.tripCode),
		direction: text(obj(transport.destination)?.name),
		from,
		to,
		stops,
		path: parsePath(leg.coords),
		notes: parseNotes(leg.infos),
		cancelled: isCancelled(leg, origin, dest)
	};
	if (kind === 'walk' && typeof leg.distance === 'number') result.walkMetres = leg.distance;
	// A change on foot after a ride comes as the ride's `interchange`, not as a leg of its own.
	const transferPath = parsePath(obj(leg.interchange)?.coords);
	if (kind === 'ride' && transferPath.length >= 2) result.transferPath = transferPath;
	return result;
}

export function parseJourneys(data: unknown): Journey[] {
	const raw = obj(data)?.journeys;
	if (!Array.isArray(raw)) return [];
	const journeys: Journey[] = [];
	for (const item of raw) {
		const j = obj(item);
		if (!j || !Array.isArray(j.legs)) continue;
		const legs = j.legs.flatMap((l) => {
			const leg = parseLeg(l);
			return leg ? [leg] : [];
		});
		if (legs.length > 0) {
			journeys.push({ legs, interchanges: Number(j.interchanges) || 0 });
		}
	}
	return journeys;
}

function uniqueNotes(a: Note[], b: Note[]): Note[] {
	const seen = new Set(a.map((n) => n.id));
	return [...a, ...b.filter((n) => !seen.has(n.id))];
}

/**
 * Rides, walks and "stay on board" points to show. Where the vehicle continues with
 * the same line and direction the rides are merged; where line or direction changes
 * the "stay" leg is kept between them. 'none' legs are dropped.
 */
export function steps(j: Journey): Leg[] {
	const out: Leg[] = [];
	let stay: Leg | null = null;
	for (const leg of j.legs) {
		const last = out[out.length - 1];
		if (leg.kind === 'stay') {
			stay = leg;
		} else if (leg.kind === 'ride' && stay && last?.kind === 'ride') {
			if (leg.line === last.line && leg.direction === last.direction) {
				// Both legs meet at the same stop: keep it once.
				const merged: Leg = {
					...last,
					to: leg.to,
					stops: [...last.stops, ...leg.stops.slice(1)],
					path: [...last.path, ...leg.path],
					notes: uniqueNotes(last.notes, leg.notes),
					cancelled: last.cancelled || leg.cancelled
				};
				// The walk after the merged ride is the one after its second part.
				if (leg.transferPath) merged.transferPath = leg.transferPath;
				else delete merged.transferPath;
				out[out.length - 1] = merged;
			} else {
				out.push(stay, leg);
			}
			stay = null;
		} else if (leg.kind === 'ride' || leg.kind === 'walk') {
			out.push(leg);
			stay = null;
		}
	}
	return out;
}

export function departure(j: Journey): Date {
	const from = j.legs[0].from;
	return from.depLive ?? (from.depPlanned as Date);
}

export function arrival(j: Journey): Date {
	const to = j.legs[j.legs.length - 1].to;
	return to.arrLive ?? (to.arrPlanned as Date);
}

export function plannedDeparture(j: Journey): Date {
	return j.legs[0].from.depPlanned as Date;
}

/**
 * Identity of a trip across answers and refreshes: planned departure plus each ride's line and
 * origin and each walk's ends and distance. Only timetable data, never live times.
 */
export function journeyKey(j: Journey): string {
	const parts = j.legs.flatMap((l) => {
		if (l.kind === 'ride') return [`${l.line}@${l.from.name}`];
		if (l.kind === 'walk') return [`~${l.from.name}>${l.to.name}/${l.walkMetres ?? ''}`];
		return [];
	});
	return `${plannedDeparture(j).toISOString()}|${parts.join('>')}`;
}

function byDeparture(a: Journey, b: Journey): number {
	return plannedDeparture(a).getTime() - plannedDeparture(b).getTime();
}

export function tripParams(req: TripRequest): Record<string, string> {
	const { date, time } = berlinParts(req.when);
	return {
		type_origin: efaType(req.from),
		name_origin: req.from.id,
		type_destination: efaType(req.to),
		name_destination: req.to.id,
		itdDate: date,
		itdTime: time,
		itdTripDateTimeDepArr: req.mode,
		calcNumberOfTrips: '5',
		useRealtime: '1',
		...optionsToParams(req.options)
	};
}

/**
 * Trips that fit the request, sorted by departure. EFA ignores the bound in arrival
 * mode, so trips arriving after `when` are dropped (live arrival counts).
 */
export function keepForRequest(js: Journey[], req: TripRequest): Journey[] {
	const when = req.when.getTime();
	return js
		.filter((j) =>
			req.mode === 'dep' ? plannedDeparture(j).getTime() >= when : arrival(j).getTime() <= when
		)
		.sort(byDeparture);
}

/** Shown plus incoming, deduplicated by journeyKey (incoming wins: fresher), sorted. */
export function mergeJourneys(shown: Journey[], incoming: Journey[]): Journey[] {
	const byKey = new Map<string, Journey>();
	for (const j of [...shown, ...incoming]) byKey.set(journeyKey(j), j);
	return [...byKey.values()].sort(byDeparture);
}

/** Shown trips with fresher versions swapped in (same key); order kept, nothing added. */
export function replaceShown(shown: Journey[], fresh: Journey[]): Journey[] {
	const byKey = new Map(fresh.map((j) => [journeyKey(j), j]));
	return shown.map((j) => byKey.get(journeyKey(j)) ?? j);
}

/** For "earlier" results: only trips departing before the first one already shown. */
export function onlyBefore(js: Journey[], firstShown: Journey): Journey[] {
	const limit = plannedDeparture(firstShown).getTime();
	return js.filter((j) => plannedDeparture(j).getTime() < limit);
}

/**
 * Leave at the last shown planned departure minute (no +1): a second trip leaving
 * in that same minute is not skipped, and mergeJourneys drops the repeat.
 */
export function laterRequest(req: TripRequest, shown: Journey[]): TripRequest {
	if (shown.length === 0) return req;
	const last = Math.max(...shown.map((j) => plannedDeparture(j).getTime()));
	return { ...req, mode: 'dep', when: new Date(last) };
}

export function earlierRequest(req: TripRequest, shown: Journey[]): TripRequest {
	if (shown.length === 0) return req;
	const first = [...shown].sort(byDeparture)[0];
	return { ...req, mode: 'arr', when: new Date(arrival(first).getTime() - MINUTE) };
}

/**
 * Indexes into `steps(j)` of rides whose change can no longer be made: the live
 * arrival plus the walk to the next ride is later than that ride's live departure.
 * Changes across a 'stay' are never flagged.
 */
export function tightChanges(j: Journey): number[] {
	const list = steps(j);
	const tight: number[] = [];
	list.forEach((leg, i) => {
		if (leg.kind !== 'ride' || leg.cancelled) return;
		let k = i + 1;
		let walkMs = 0;
		if (list[k]?.kind === 'walk') {
			const w = list[k];
			if (w.from.depPlanned && w.to.arrPlanned) {
				walkMs = Math.max(0, w.to.arrPlanned.getTime() - w.from.depPlanned.getTime());
			}
			k++;
		}
		const next = list[k];
		if (next?.kind !== 'ride' || next.cancelled) return;
		const arr = (leg.to.arrLive ?? leg.to.arrPlanned)?.getTime();
		const dep = (next.from.depLive ?? next.from.depPlanned)?.getTime();
		if (arr === undefined || dep === undefined) return;
		if (arr + walkMs > dep) tight.push(i);
	});
	return tight;
}
