// The only module components call for EFA data: request, timeout, parse.
import { parseAlertFeed, type Alert } from './alerts';
import { boardParams, applySkip, parseBoard, type Departure } from './board';
import { EfaError, efaGet } from './client';
import { parseNearby, parsePlaces } from './places';
import { parseRide, rideParams } from './ride';
import {
	earlierRequest,
	journeyKey,
	keepForRequest,
	laterRequest,
	onlyBefore,
	parseJourneys,
	plannedDeparture,
	tripParams
} from './trips';
import type { Journey, NearbyStop, Place, Stop, TripRequest } from './types';

const BOARD_SIZE = 20;
const EARLIER_TRIES = 3;
const EARLIER_STEP_MS = 30 * 60_000;
const REFRESH_MAX_REQUESTS = 6;
const ALERTS_TTL_MS = 5 * 60_000;
let timeoutMs = 15_000;

/** Test hook: the request timeout in ms (default 15000). */
export function _setTimeoutMs(ms: number): void {
	timeoutMs = ms;
}

/** Requests with the caller's signal plus a timeout; a timeout is an EfaError('network'). */
async function get(
	endpoint: string,
	params: Record<string, string>,
	signal?: AbortSignal
): Promise<unknown> {
	const timeout = AbortSignal.timeout(timeoutMs);
	const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
	try {
		return await efaGet(endpoint, params, combined);
	} catch (e) {
		if (signal?.aborted) throw e; // the caller gave up: its own AbortError
		if (timeout.aborted) throw new EfaError('network', `${endpoint}: timeout`);
		throw e;
	}
}

export async function searchPlaces(
	q: string,
	near?: { lat: number; lon: number },
	signal?: AbortSignal
): Promise<Place[]> {
	return parsePlaces(
		await get('XML_STOPFINDER_REQUEST', { type_sf: 'any', name_sf: q }, signal),
		near
	);
}

export async function nearbyStops(
	at: { lat: number; lon: number },
	signal?: AbortSignal
): Promise<NearbyStop[]> {
	const name = `${at.lon.toFixed(5)}:${at.lat.toFixed(5)}:WGS84[dd.ddddd]`;
	return parseNearby(
		await get('XML_STOPFINDER_REQUEST', { type_sf: 'coord', name_sf: name }, signal)
	);
}

/**
 * A page of departures from `after` (else now). `skip` (see nextPage) leaves out what
 * was shown already; if that empties the page, it moves on by one minute.
 */
export async function departures(
	stopId: string,
	after?: Date,
	signal?: AbortSignal,
	skip: string[] = []
): Promise<Departure[]> {
	const fetchPage = async (from: Date | undefined, extra: number) =>
		parseBoard(await get('XML_DM_REQUEST', boardParams(stopId, from, BOARD_SIZE + extra), signal));
	if (skip.length === 0) return fetchPage(after, 0);
	const found = await fetchPage(after, skip.length);
	const fresh = applySkip(found, skip).slice(0, BOARD_SIZE);
	if (fresh.length === 0 && found.length > 0 && after) {
		return fetchPage(new Date(after.getTime() + 60_000), 0);
	}
	return fresh;
}

export async function trips(req: TripRequest, signal?: AbortSignal): Promise<Journey[]> {
	const data = await get('XML_TRIP_REQUEST2', tripParams(req), signal);
	return keepForRequest(parseJourneys(data), req);
}

/**
 * Trips from the last shown planned departure on. If every trip in the answer is
 * shown already (several in that same minute), asks once more from the next minute, so Later
 * doesn't wrongly say there is nothing more. Merge the result with mergeJourneys.
 */
export async function laterTrips(
	req: TripRequest,
	shown: Journey[],
	signal?: AbortSignal
): Promise<Journey[]> {
	const r = laterRequest(req, shown);
	const found = await trips(r, signal);
	const known = new Set(shown.map(journeyKey));
	if (found.length === 0 || found.some((j) => !known.has(journeyKey(j)))) return found;
	return trips({ ...r, when: new Date(r.when.getTime() + 60_000) }, signal);
}

/**
 * Trips leaving before the first shown one (sorted). If an answer has none, the arrive-by time
 * steps back another 30 min, at most three tries in all; [] means "no earlier".
 */
export async function earlierTrips(
	req: TripRequest,
	shown: Journey[],
	signal?: AbortSignal
): Promise<Journey[]> {
	if (shown.length === 0) return [];
	const first = shown.reduce((a, b) =>
		plannedDeparture(b).getTime() < plannedDeparture(a).getTime() ? b : a
	);
	let r = earlierRequest(req, shown);
	for (let i = 0; i < EARLIER_TRIES; i++) {
		const found = onlyBefore(await trips(r, signal), first);
		if (found.length > 0) return found;
		r = { ...r, when: new Date(r.when.getTime() - EARLIER_STEP_MS) };
	}
	return [];
}

/**
 * Fresh versions of the shown trips (for the live refresh; apply with replaceShown). Asks
 * "leave at" from the first shown trip not refreshed yet, again and again, so paged results
 * are covered too; a trip the planner no longer returns keeps its old times. Trips not shown
 * are never returned, so a refresh adds no cards. At most six requests per refresh.
 */
export async function refreshTrips(
	req: TripRequest,
	shown: Journey[],
	signal?: AbortSignal
): Promise<Journey[]> {
	const wanted = new Set(shown.map(journeyKey));
	const fresh = new Map<string, Journey>();
	const asked = new Set<string>();
	for (let n = 0; n < REFRESH_MAX_REQUESTS; n++) {
		const next = shown.find((j) => !fresh.has(journeyKey(j)) && !asked.has(journeyKey(j)));
		if (!next) break;
		asked.add(journeyKey(next));
		const found = await trips({ ...req, mode: 'dep', when: plannedDeparture(next) }, signal);
		for (const j of found) if (wanted.has(journeyKey(j))) fresh.set(journeyKey(j), j);
	}
	return [...fresh.values()];
}

export async function ride(
	src: { lineId: string; stopPointId: string; tripCode: string; planned: Date },
	signal?: AbortSignal
): Promise<{ stops: Stop[]; path: [number, number][]; currentIndex: number }> {
	return parseRide(
		await get('XML_STOPSEQCOORD_REQUEST', rideParams(src), signal),
		src.stopPointId,
		src.planned
	);
}

let alertsCache: { at: number; value: Alert[] } | null = null;

export function _resetAlertsCache(): void {
	alertsCache = null;
}

/** All current alerts, cached in memory for 5 minutes. */
export async function alerts(signal?: AbortSignal): Promise<Alert[]> {
	if (alertsCache && Date.now() - alertsCache.at < ALERTS_TTL_MS) return [...alertsCache.value];
	const raw = await get('XML_ADDINFO_REQUEST', {}, signal);
	const value = parseAlertFeed(raw);
	const infos = (raw as { infos?: { current?: unknown } } | null)?.infos;
	if (Array.isArray(infos?.current)) alertsCache = { at: Date.now(), value };
	return [...value];
}
