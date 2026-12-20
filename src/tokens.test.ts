// WCAG AA (4.5:1) for every text/background pair the components use, in light and dark.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/app.css', 'utf8');

function declarations(block: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[name] = value.trim();
	return out;
}

const light = declarations(/:root\s*\{([\s\S]*?)\n\}/.exec(css)![1]);
const darkBlock = /prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([\s\S]*?)\n\t\}/.exec(css)![1];
const dark = { ...light, ...declarations(darkBlock) };

function rgb(hex: string): [number, number, number] {
	let h = hex.replace('#', '');
	if (h.length === 3) h = [...h].map((c) => c + c).join('');
	if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`not a hex colour: ${hex}`);
	return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
}

function luminance(hex: string): number {
	const [r, g, b] = rgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

const TONES = ['ontime', 'minor', 'major', 'cancelled', 'planned'];
const MODES = ['regional', 'longDistance', 'sbahn', 'tram', 'bus', 'onDemand', 'other'];
const SURFACES = ['--bg', '--surface', '--surface-2'];

const pairs: [string, string][] = [
	...SURFACES.flatMap((s): [string, string][] => [
		['--text', s],
		['--text-muted', s],
		['--accent', s]
	]),
	['--on-accent', '--accent'],
	['--surface', '--tone-major'], // solid danger button
	...TONES.flatMap((t): [string, string][] => [
		[`--tone-${t}`, `--tone-${t}-bg`],
		...SURFACES.map((s): [string, string] => [`--tone-${t}`, s])
	]),
	...MODES.map((mo): [string, string] => ['--mode-text', `--mode-${mo}`])
];

// WCAG 1.4.11 (3:1) for control boundaries and state indicators.
const nonText: [string, string][] = [
	...SURFACES.map((s): [string, string] => ['--border-strong', s]),
	...SURFACES.map((s): [string, string] => ['--focus', s]),
	['--accent', '--accent-soft'] // active nav icon on its pill
];

describe('colour tokens', () => {
	for (const [name, scheme] of [
		['light', light],
		['dark', dark]
	] as const) {
		it(`meet AA contrast in the ${name} scheme`, () => {
			const failing = pairs
				.map(([fg, bg]) => ({ pair: `${fg} on ${bg}`, ratio: contrast(scheme[fg], scheme[bg]) }))
				.filter((p) => p.ratio < 4.5)
				.map((p) => `${p.pair}: ${p.ratio.toFixed(2)}`);
			expect(failing).toEqual([]);
		});
	}

	for (const [name, scheme] of [
		['light', light],
		['dark', dark]
	] as const) {
		it(`give controls and indicators 3:1 in the ${name} scheme`, () => {
			const failing = nonText
				.map(([fg, bg]) => ({ pair: `${fg} on ${bg}`, ratio: contrast(scheme[fg], scheme[bg]) }))
				.filter((p) => p.ratio < 3)
				.map((p) => `${p.pair}: ${p.ratio.toFixed(2)}`);
			expect(failing).toEqual([]);
		});
	}

	it('give the dark scheme its own surfaces and tones', () => {
		for (const key of ['--bg', '--surface', '--text', ...TONES.map((t) => `--tone-${t}`)]) {
			expect(dark[key], key).not.toBe(light[key]);
		}
	});

	it('define every mode colour and tone used by the badges', () => {
		for (const mo of MODES) expect(light[`--mode-${mo}`], mo).toMatch(/^#/);
		for (const t of TONES) expect(light[`--tone-${t}-bg`], t).toMatch(/^#/);
	});
});
