import { DEFAULT_OPTIONS } from '../efa/options';
import type { Mode, Place, TripOptions } from '../efa/types';
import { isLocale } from '../i18n/locales';

export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'fahrplan:v1';

export const LIMITS = {
	savedPlaces: 30,
	recentPlaces: 10,
	savedStops: 12,
	savedTrips: 20,
	recentLines: 50
} as const;

export interface SavedPlace {
	label: string;
	place: Place;
}
export interface SavedTrip {
	from: Place;
	to: Place;
}

export interface Stored {
	v: 1;
	savedPlaces: SavedPlace[];
	recentPlaces: Place[];
	savedStops: Place[];
	savedTrips: SavedTrip[];
	recentLines: string[];
	options: TripOptions;
	locale?: string;
	/** The first-visit storage notice was dismissed. Optional field of v1: older saves simply lack it (= not yet seen). */
	noticeSeen?: true;
}

export type SaveResult = { ok: true } | { ok: false; reason: 'full' | 'invalid' };
export type ImportResult = { ok: true } | { ok: false; reason: 'invalid' | 'version' };

const KINDS: readonly Place['kind'][] = ['stop', 'address', 'poi', 'street', 'coord', 'other'];
const MODES: readonly Mode[] = ['regional', 'longDistance', 'sbahn', 'tram', 'bus', 'onDemand'];
const MAX_TEXT = 300;

// ---- pure helpers (no runes, no storage access) -------------------------------------------

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TEXT;

export function defaultStored(): Stored {
	return {
		v: 1,
		savedPlaces: [],
		recentPlaces: [],
		savedStops: [],
		savedTrips: [],
		recentLines: [],
		options: { ...DEFAULT_OPTIONS, modes: { ...DEFAULT_OPTIONS.modes } }
	};
}

/** A clean copy of a valid place, or null. */
export function cleanPlace(v: unknown): Place | null {
	if (!isObj(v)) return null;
	const { id, name, lat, lon, kind } = v;
	if (!text(id) || id === '' || !text(name)) return null;
	if (typeof lat !== 'number' || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
	if (typeof lon !== 'number' || !Number.isFinite(lon) || Math.abs(lon) > 180) return null;
	if (!KINDS.includes(kind as Place['kind'])) return null;
	return { id, name, lat, lon, kind: kind as Place['kind'] };
}

export function cleanOptions(v: unknown): TripOptions {
	const out = defaultStored().options;
	if (!isObj(v)) return out;
	if (isObj(v.modes)) {
		for (const m of MODES) if (typeof v.modes[m] === 'boolean') out.modes[m] = v.modes[m];
	}
	if (
		v.maxChanges === null ||
		v.maxChanges === 0 ||
		v.maxChanges === 1 ||
		v.maxChanges === 2 ||
		v.maxChanges === 3
	) {
		out.maxChanges = v.maxChanges;
	}
	if (v.changeSpeed === 'slow' || v.changeSpeed === 'normal' || v.changeSpeed === 'fast') {
		out.changeSpeed = v.changeSpeed;
	}
	if (v.prefer === 'fastest' || v.prefer === 'fewestChanges' || v.prefer === 'leastWalking') {
		out.prefer = v.prefer;
	}
	if (typeof v.stepFree === 'boolean') out.stepFree = v.stepFree;
	return out;
}

function list<T>(v: unknown, clean: (x: unknown) => T | null, max: number): T[] {
	if (!Array.isArray(v)) return [];
	const out: T[] = [];
	for (const x of v) {
		const c = clean(x);
		if (c) out.push(c);
		if (out.length >= max) break;
	}
	return out;
}

const dedupe = <T>(xs: T[], key: (x: T) => string): T[] => {
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not reactive state
	const seen = new Set<string>();
	return xs.filter((x) => {
		const k = key(x);
		if (seen.has(k)) return false;
		seen.add(k);
		return true;
	});
};

/** Build a valid Stored from any value of the right version; invalid fields fall back to defaults. */
export function sanitize(v: Raw): Stored {
	const s = defaultStored();
	s.savedPlaces = list(
		v.savedPlaces,
		(x) => {
			if (!isObj(x) || !text(x.label)) return null;
			const place = cleanPlace(x.place);
			return place ? { label: x.label, place } : null;
		},
		LIMITS.savedPlaces
	);
	s.recentPlaces = dedupe(list(v.recentPlaces, cleanPlace, LIMITS.recentPlaces), (p) => p.id);
	s.savedStops = dedupe(list(v.savedStops, cleanPlace, LIMITS.savedStops), (p) => p.id);
	s.savedTrips = list(
		v.savedTrips,
		(x) => {
			if (!isObj(x)) return null;
			const from = cleanPlace(x.from);
			const to = cleanPlace(x.to);
			return from && to ? { from, to } : null;
		},
		LIMITS.savedTrips
	);
	s.recentLines = dedupe(
		list(v.recentLines, (x) => (text(x) && x !== '' ? x : null), LIMITS.recentLines),
		(x) => x
	);
	s.options = cleanOptions(v.options);
	if (isLocale(v.locale)) s.locale = v.locale;
	if (v.noticeSeen === true) s.noticeSeen = true;
	return s;
}

/** Parse a JSON text into Stored, or say why not. Never throws. */
export function parseStored(
	raw: string
): { ok: true; stored: Stored } | { ok: false; reason: 'invalid' | 'version' } {
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		return { ok: false, reason: 'invalid' };
	}
	if (!isObj(data) || typeof data.v !== 'number') return { ok: false, reason: 'invalid' };
	if (data.v !== SCHEMA_VERSION) return { ok: false, reason: 'version' };
	return { ok: true, stored: sanitize(data) };
}

// ---- device state -------------------------------------------------------------------------

/** UI hint: false once reading or writing localStorage has failed (private mode, full disk). */
export const storageStatus = $state({ works: true });

function readRaw(): string | null {
	try {
		return localStorage.getItem(STORAGE_KEY);
	} catch {
		storageStatus.works = false;
		return null;
	}
}

/** Read and validate the saved state; anything missing, broken or of another version gives defaults. */
export function load(): Stored {
	const raw = readRaw();
	if (raw === null) return defaultStored();
	const parsed = parseStored(raw);
	return parsed.ok ? parsed.stored : defaultStored();
}

export const stored: Stored = $state(load());

function persist(): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify($state.snapshot(stored)));
		storageStatus.works = true;
	} catch {
		storageStatus.works = false; // keep working in memory
	}
}

function replace(next: Stored): void {
	Object.assign(stored, next);
	if (next.locale === undefined) delete stored.locale;
	if (next.noticeSeen === undefined) delete stored.noticeSeen;
}

/** Replace the whole state (validated) and persist. */
export function save(s: Stored): void {
	replace(sanitize(s as unknown as Raw));
	persist();
}

/** Replace the trip options (validated field by field) and persist. */
export function setOptions(o: TripOptions): void {
	stored.options = cleanOptions(o);
	persist();
}

/** Set the UI language (one of the seven supported, or undefined for "follow the browser") and persist. Unknown values are ignored. */
export function setLocale(l: string | undefined): void {
	if (l === undefined) {
		delete stored.locale;
	} else if (isLocale(l)) {
		stored.locale = l;
	} else {
		return;
	}
	persist();
}

/** Hide the first-visit notice for good. Without working storage it stays hidden for this page load only. */
export function dismissNotice(): void {
	stored.noticeSeen = true;
	persist();
}

const pick = (p: Place): Place => ({
	id: p.id,
	name: p.name,
	lat: p.lat,
	lon: p.lon,
	kind: p.kind
});
const FULL: SaveResult = { ok: false, reason: 'full' };
const INVALID: SaveResult = { ok: false, reason: 'invalid' };
const OK: SaveResult = { ok: true };

/** Remember a searched place. Coordinate places (the device location) are never kept: privacy promise. */
export function addRecent(p: Place): void {
	const c = cleanPlace(p);
	if (!c || c.kind === 'coord') return;
	stored.recentPlaces = [c, ...stored.recentPlaces.filter((r) => r.id !== c.id)].slice(
		0,
		LIMITS.recentPlaces
	);
	persist();
}

/** Save a place under a label (trimmed; must not be empty). */
export function savePlace(label: string, p: Place): SaveResult {
	const c = cleanPlace(p);
	const name = typeof label === 'string' ? label.trim() : '';
	if (!c || name === '' || !text(name)) return INVALID;
	if (stored.savedPlaces.length >= LIMITS.savedPlaces) return FULL;
	stored.savedPlaces.push({ label: name, place: c });
	persist();
	return OK;
}

export function saveStop(p: Place): SaveResult {
	const c = cleanPlace(p);
	if (!c) return INVALID;
	if (stored.savedStops.some((s) => s.id === c.id)) return OK;
	if (stored.savedStops.length >= LIMITS.savedStops) return FULL;
	stored.savedStops.push(pick(c));
	persist();
	return OK;
}

/** A coordinate place (the device location) may be kept only as a place the user saved and named. */
const named = (p: Place): boolean =>
	p.kind !== 'coord' || stored.savedPlaces.some((s) => s.place.id === p.id);

/** Save a From/To pair. A coordinate end must be a saved place first (savePlace with a name). */
export function saveTrip(from: Place, to: Place): SaveResult {
	const f = cleanPlace(from);
	const t = cleanPlace(to);
	if (!f || !t || !named(f) || !named(t)) return INVALID;
	if (stored.savedTrips.some((s) => s.from.id === f.id && s.to.id === t.id)) return OK;
	if (stored.savedTrips.length >= LIMITS.savedTrips) return FULL;
	stored.savedTrips.push({ from: f, to: t });
	persist();
	return OK;
}

function removeAt(arr: unknown[], i: number): void {
	if (Number.isInteger(i) && i >= 0 && i < arr.length) {
		arr.splice(i, 1);
		persist();
	}
}

function moveAt(arr: unknown[], i: number, j: number): void {
	const ok = (n: number) => Number.isInteger(n) && n >= 0 && n < arr.length;
	if (!ok(i) || !ok(j) || i === j) return;
	const [item] = arr.splice(i, 1);
	arr.splice(j, 0, item);
	persist();
}

export const removePlace = (i: number) => removeAt(stored.savedPlaces, i);
export const removeRecent = (i: number) => removeAt(stored.recentPlaces, i);

/** Rename a saved place. The name is trimmed; an empty or too long name or a bad index is refused. */
export function renamePlace(i: number, label: string): boolean {
	const name = typeof label === 'string' ? label.trim() : '';
	const ok = Number.isInteger(i) && i >= 0 && i < stored.savedPlaces.length;
	if (!ok || name === '' || !text(name)) return false;
	stored.savedPlaces[i].label = name;
	persist();
	return true;
}
export const movePlace = (i: number, j: number) => moveAt(stored.savedPlaces, i, j);
export const removeStop = (i: number) => removeAt(stored.savedStops, i);
export const moveStop = (i: number, j: number) => moveAt(stored.savedStops, i, j);
export const removeTrip = (i: number) => removeAt(stored.savedTrips, i);
export const moveTrip = (i: number, j: number) => moveAt(stored.savedTrips, i, j);

/** Remember line IDs, newest first, at most 50. */
export function rememberLines(ids: string[]): void {
	const fresh = ids.filter((x) => text(x) && x !== '');
	stored.recentLines = dedupe([...fresh, ...stored.recentLines], (x) => x).slice(
		0,
		LIMITS.recentLines
	);
	persist();
}

export function exportJson(): string {
	return JSON.stringify($state.snapshot(stored), null, 2);
}

export function importJson(raw: string): ImportResult {
	const parsed = parseStored(raw);
	if (!parsed.ok) return parsed;
	replace(parsed.stored);
	persist();
	return { ok: true };
}

export function clearAll(): void {
	replace(defaultStored());
	try {
		localStorage.removeItem(STORAGE_KEY);
	} catch {
		storageStatus.works = false;
	}
}
