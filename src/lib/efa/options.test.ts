import { describe, expect, it } from 'vitest';
import {
	DEFAULT_OPTIONS,
	MOT_GROUPS,
	activeOptionKeys,
	countNonDefault,
	decodeOptions,
	encodeOptions,
	modeOfClass,
	optionsToParams
} from './options';
import type { Mode, TripOptions } from './types';

const withModes = (modes: Partial<Record<Mode, boolean>>): TripOptions => ({
	...DEFAULT_OPTIONS,
	modes: { ...DEFAULT_OPTIONS.modes, ...modes }
});

describe('optionsToParams', () => {
	it('sends nothing for the defaults', () => {
		expect(optionsToParams(DEFAULT_OPTIONS)).toEqual({});
	});

	it('maps maxChanges, including 0', () => {
		expect(optionsToParams({ ...DEFAULT_OPTIONS, maxChanges: 0 })).toEqual({ maxChanges: '0' });
		expect(optionsToParams({ ...DEFAULT_OPTIONS, maxChanges: 2 })).toEqual({ maxChanges: '2' });
	});

	it('maps the change speed', () => {
		expect(optionsToParams({ ...DEFAULT_OPTIONS, changeSpeed: 'slow' })).toEqual({
			changeSpeed: 'slow'
		});
		expect(optionsToParams({ ...DEFAULT_OPTIONS, changeSpeed: 'fast' })).toEqual({
			changeSpeed: 'fast'
		});
	});

	it('maps the preference to routeType', () => {
		expect(optionsToParams({ ...DEFAULT_OPTIONS, prefer: 'leastWalking' })).toEqual({
			routeType: 'leastwalking'
		});
		expect(optionsToParams({ ...DEFAULT_OPTIONS, prefer: 'fewestChanges' })).toEqual({
			routeType: 'leastinterchange'
		});
	});

	it('maps step-free to the four impaired-access params', () => {
		expect(optionsToParams({ ...DEFAULT_OPTIONS, stepFree: true })).toEqual({
			imparedOptionsActive: '1',
			wheelchair: 'on',
			noSolidStairs: 'on',
			noEscalators: 'on'
		});
	});

	it('excludes every index of a switched-off mode', () => {
		const p = optionsToParams(withModes({ bus: false }));
		expect(p.excludedMeans).toBe('checkbox');
		const expected = Object.fromEntries(MOT_GROUPS.bus.map((i) => [`exclMOT_${i}`, '1']));
		expect(MOT_GROUPS.bus.length).toBeGreaterThan(0);
		expect(p).toEqual({ excludedMeans: 'checkbox', ...expected });
	});

	it('never lets the mode groups overlap', () => {
		const all = Object.values(MOT_GROUPS).flat();
		expect(new Set(all).size).toBe(all.length);
	});

	it('combines everything', () => {
		const p = optionsToParams({
			modes: { ...DEFAULT_OPTIONS.modes, tram: false },
			maxChanges: 1,
			changeSpeed: 'slow',
			prefer: 'fewestChanges',
			stepFree: true
		});
		expect(p.maxChanges).toBe('1');
		expect(p.changeSpeed).toBe('slow');
		expect(p.routeType).toBe('leastinterchange');
		expect(p.wheelchair).toBe('on');
		expect(p.excludedMeans).toBe('checkbox');
	});
});

describe('countNonDefault / activeOptionKeys', () => {
	it('is zero for the defaults', () => {
		expect(countNonDefault(DEFAULT_OPTIONS)).toBe(0);
		expect(activeOptionKeys(DEFAULT_OPTIONS)).toEqual([]);
	});

	it('counts the modes as one however many are off', () => {
		expect(countNonDefault(withModes({ bus: false }))).toBe(1);
		expect(countNonDefault(withModes({ bus: false, tram: false, sbahn: false }))).toBe(1);
	});

	it('counts each other differing field once', () => {
		const o: TripOptions = {
			modes: { ...DEFAULT_OPTIONS.modes, bus: false },
			maxChanges: 0,
			changeSpeed: 'fast',
			prefer: 'leastWalking',
			stepFree: true
		};
		expect(countNonDefault(o)).toBe(5);
		expect(activeOptionKeys(o)).toHaveLength(5);
	});

	it('lists a key per active option', () => {
		expect(activeOptionKeys({ ...DEFAULT_OPTIONS, stepFree: true })).toEqual([
			'options_summary_stepFree'
		]);
	});
});

describe('encodeOptions / decodeOptions', () => {
	const samples: TripOptions[] = [
		DEFAULT_OPTIONS,
		withModes({ regional: false, onDemand: false }),
		withModes({
			regional: false,
			longDistance: false,
			sbahn: false,
			tram: false,
			bus: false,
			onDemand: false
		}),
		{
			...DEFAULT_OPTIONS,
			maxChanges: 0,
			changeSpeed: 'slow',
			prefer: 'leastWalking',
			stepFree: true
		},
		{ ...DEFAULT_OPTIONS, maxChanges: 3, changeSpeed: 'fast', prefer: 'fewestChanges' }
	];

	it.each(samples.map((o, i) => [i, o] as const))('round-trips sample %i', (_i, o) => {
		expect(decodeOptions(encodeOptions(o))).toEqual(o);
	});

	it('is compact and URL-safe', () => {
		for (const o of samples) expect(encodeOptions(o)).toMatch(/^[A-Za-z0-9._~-]*$/);
		expect(encodeOptions(DEFAULT_OPTIONS)).toBe('');
		for (const o of samples) expect(encodeOptions(o).length).toBeLessThanOrEqual(24);
	});

	it('falls back to the defaults for garbage', () => {
		for (const bad of ['%%%', '', 'zzz', '{"modes":1}', 'm=;;;', 'm11', 'x'.repeat(500)]) {
			expect(decodeOptions(bad)).toEqual(DEFAULT_OPTIONS);
		}
	});

	it('ignores inherited object keys', () => {
		for (const bad of [
			'stoString',
			'ptoString',
			'sconstructor',
			'pconstructor',
			'p__proto__',
			's__proto__'
		]) {
			expect(decodeOptions(bad)).toEqual(DEFAULT_OPTIONS);
		}
	});

	it('uses defaults for missing or invalid fields only', () => {
		expect(decodeOptions('c2')).toEqual({ ...DEFAULT_OPTIONS, maxChanges: 2 });
		expect(decodeOptions('c2.w1')).toEqual({ ...DEFAULT_OPTIONS, maxChanges: 2, stepFree: true });
		expect(decodeOptions('c9')).toEqual(DEFAULT_OPTIONS);
		expect(decodeOptions('c2.sx')).toEqual(DEFAULT_OPTIONS);
		expect(decodeOptions('c2.c1')).toEqual(DEFAULT_OPTIONS);
	});
});

describe('modeOfClass', () => {
	it('maps EFA product classes to the option groups (badge colours)', () => {
		expect(modeOfClass(13)).toBe('regional');
		expect(modeOfClass(16)).toBe('longDistance');
		expect(modeOfClass(1)).toBe('sbahn');
		expect(modeOfClass(3)).toBe('tram');
		expect(modeOfClass(4)).toBe('tram');
		expect(modeOfClass(5)).toBe('bus');
		expect(modeOfClass(6)).toBe('bus');
		expect(modeOfClass(10)).toBe('onDemand');
	});
	it('gives "other" for classes without a group and for unknown values', () => {
		expect(modeOfClass(0)).toBe('other');
		expect(modeOfClass(9)).toBe('other');
		expect(modeOfClass(-1)).toBe('other');
		expect(modeOfClass(100)).toBe('other');
	});
});
