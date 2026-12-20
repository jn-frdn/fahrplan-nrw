import type { Mode, TripOptions } from './types';

export const DEFAULT_OPTIONS: TripOptions = {
	modes: {
		regional: true,
		longDistance: true,
		sbahn: true,
		tram: true,
		bus: true,
		onDemand: true
	},
	maxChanges: null,
	changeSpeed: 'normal',
	prefer: 'fastest',
	stepFree: false
};

const MODES: readonly Mode[] = ['regional', 'longDistance', 'sbahn', 'tram', 'bus', 'onDemand'];

/**
 * exclMOT indices per toggle. Derived from tests/live/options-mot.spec.ts (MOT_PROBE=1)
 * against westfalenfahrplan.de; "observed" means an index removed exactly those rides.
 *
 * Index 0 is deliberately in no group: it excludes every rail product at once (RB/RE,
 * ICE/IC and the rare class-0 "Zug"), so it would make "regional off" also drop ICE.
 * Indices 2, 7, 10 and 19 never showed up on the probed routes (no U-Bahn, express bus
 * or citizen bus in range; the on-demand class was not isolated), so they follow the
 * EFA convention. 8 (cable car), 9 (ship) and 11 (other) have no toggle.
 */
export const MOT_GROUPS: Record<Mode, number[]> = {
	regional: [13], // observed: all RB and RE
	longDistance: [14, 15, 16], // observed: "Zug" rides numbered like ICE/IC (e.g. 654, 954, 1340)
	sbahn: [1], // observed: S1 Dortmund-Bochum
	tram: [2, 3, 4], // 3 observed (Bielefeld Stadtbahn), 4 observed (Koeln Stadtbahn/tram); 2 U-Bahn by convention
	bus: [5, 6, 7, 19], // 5 city bus and 6 regional bus observed; 7 express and 19 citizen bus by convention
	onDemand: [10] // by convention (AST / Rufbus / TaxiBus)
};

/** The option group of an EFA product class (picks a line badge's colour); 'other' if none. */
export function modeOfClass(productClass: number): Mode | 'other' {
	return MODES.find((m) => MOT_GROUPS[m].includes(productClass)) ?? 'other';
}

const ROUTE_TYPE = {
	fastest: undefined,
	fewestChanges: 'leastinterchange',
	leastWalking: 'leastwalking'
} as const;

export function optionsToParams(o: TripOptions): Record<string, string> {
	const params: Record<string, string> = {};
	const off = MODES.filter((m) => !o.modes[m]);
	if (off.length > 0) {
		params.excludedMeans = 'checkbox';
		for (const m of off) for (const i of MOT_GROUPS[m]) params[`exclMOT_${i}`] = '1';
	}
	if (o.maxChanges !== null) params.maxChanges = String(o.maxChanges);
	if (o.changeSpeed !== DEFAULT_OPTIONS.changeSpeed) params.changeSpeed = o.changeSpeed;
	const routeType = ROUTE_TYPE[o.prefer];
	if (routeType) params.routeType = routeType;
	if (o.stepFree) {
		params.imparedOptionsActive = '1';
		params.wheelchair = 'on';
		params.noSolidStairs = 'on';
		params.noEscalators = 'on';
	}
	return params;
}

const modesChanged = (o: TripOptions) => MODES.some((m) => o.modes[m] !== DEFAULT_OPTIONS.modes[m]);

/** Message keys for the "n options active" summary, one per differing field. */
export function activeOptionKeys(o: TripOptions): string[] {
	const keys: string[] = [];
	if (modesChanged(o)) keys.push('options_summary_modes');
	if (o.maxChanges !== DEFAULT_OPTIONS.maxChanges) keys.push('options_summary_maxChanges');
	if (o.changeSpeed !== DEFAULT_OPTIONS.changeSpeed) keys.push('options_summary_changeSpeed');
	if (o.prefer !== DEFAULT_OPTIONS.prefer) keys.push('options_summary_prefer');
	if (o.stepFree !== DEFAULT_OPTIONS.stepFree) keys.push('options_summary_stepFree');
	return keys;
}

export function countNonDefault(o: TripOptions): number {
	return activeOptionKeys(o).length;
}

// URL form: dot-separated parts, only those differing from the defaults, so the
// defaults encode to ''. m = six 0/1 flags in MODES order, c = max changes 0-3,
// s = change speed (s|f), p = preference (c fewest changes | w least walking), w = step-free.
const SPEED = { slow: 's', fast: 'f' } as const;
const PREFER = { fewestChanges: 'c', leastWalking: 'w' } as const;

export function encodeOptions(o: TripOptions): string {
	const parts: string[] = [];
	if (modesChanged(o)) parts.push('m' + MODES.map((m) => (o.modes[m] ? '1' : '0')).join(''));
	if (o.maxChanges !== null) parts.push(`c${o.maxChanges}`);
	if (o.changeSpeed !== 'normal') parts.push(`s${SPEED[o.changeSpeed]}`);
	if (o.prefer !== 'fastest') parts.push(`p${PREFER[o.prefer]}`);
	if (o.stepFree) parts.push('w1');
	return parts.join('.');
}

function invert<T extends string>(map: Record<string, T>): Record<T, string> {
	return Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k])) as Record<T, string>;
}

/** Tolerant inverse of encodeOptions: any garbled part gives the defaults, missing parts default. */
export function decodeOptions(s: string): TripOptions {
	const result: TripOptions = { ...DEFAULT_OPTIONS, modes: { ...DEFAULT_OPTIONS.modes } };
	if (typeof s !== 'string' || s === '' || s.length > 64) return result;
	const speed = invert(SPEED);
	const prefer = invert(PREFER);
	const seen = new Set<string>();
	for (const part of s.split('.')) {
		const key = part[0];
		const val = part.slice(1);
		if (seen.has(key)) return fresh();
		seen.add(key);
		if (key === 'm' && /^[01]{6}$/.test(val)) {
			MODES.forEach((m, i) => (result.modes[m] = val[i] === '1'));
		} else if (key === 'c' && /^[0-3]$/.test(val)) {
			result.maxChanges = Number(val) as 0 | 1 | 2 | 3;
		} else if (key === 's' && Object.hasOwn(speed, val)) {
			result.changeSpeed = speed[val as keyof typeof speed] as TripOptions['changeSpeed'];
		} else if (key === 'p' && Object.hasOwn(prefer, val)) {
			result.prefer = prefer[val as keyof typeof prefer] as TripOptions['prefer'];
		} else if (key === 'w' && val === '1') {
			result.stepFree = true;
		} else {
			return fresh();
		}
	}
	return result;
}

function fresh(): TripOptions {
	return { ...DEFAULT_OPTIONS, modes: { ...DEFAULT_OPTIONS.modes } };
}
