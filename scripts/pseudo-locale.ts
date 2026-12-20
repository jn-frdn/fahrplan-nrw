// Pseudo-locale for e2e checks (PSEUDO=1 npm run build): every message is accented and about
// 40 % longer, so hard-coded (unaccented) UI text and layouts that cannot grow stand out.
// Only vite.config.ts uses this, and only when PSEUDO=1. A pseudo build compiles messages into
// src/lib/paraglide-pseudo and writes the site to build-pseudo/, so it can never replace the
// normal messages or build/ (scripts/assert-not-pseudo.mjs guards deploys anyway).
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { FILLER, PSEUDO_MARKER } from './pseudo-marker.mjs';

export { PSEUDO_MARKER };
export const PSEUDO_BUILD_DIR = 'build-pseudo';
export const PSEUDO_PARAGLIDE_DIR = 'src/lib/paraglide-pseudo';
const NORMAL_PARAGLIDE_DIR = 'src/lib/paraglide';

const ACCENTS: Record<string, string> = {
	a: 'á',
	b: 'ƀ',
	c: 'ç',
	d: 'đ',
	e: 'é',
	f: 'ƒ',
	g: 'ĝ',
	h: 'ĥ',
	i: 'í',
	j: 'ĵ',
	k: 'ķ',
	l: 'ĺ',
	m: 'ɱ',
	n: 'ñ',
	o: 'ó',
	p: 'þ',
	q: 'ʠ',
	r: 'ŕ',
	s: 'š',
	t: 'ţ',
	u: 'ú',
	v: 'ṽ',
	w: 'ŵ',
	x: 'ẋ',
	y: 'ý',
	z: 'ž',
	A: 'Á',
	B: 'Ɓ',
	C: 'Ç',
	D: 'Đ',
	E: 'É',
	F: 'Ƒ',
	G: 'Ĝ',
	H: 'Ĥ',
	I: 'Í',
	J: 'Ĵ',
	K: 'Ķ',
	L: 'Ĺ',
	M: 'Ṁ',
	N: 'Ñ',
	O: 'Ó',
	P: 'Þ',
	Q: 'Ǫ',
	R: 'Ŕ',
	S: 'Š',
	T: 'Ţ',
	U: 'Ú',
	V: 'Ṽ',
	W: 'Ŵ',
	X: 'Ẋ',
	Y: 'Ý',
	Z: 'Ž'
};

/** Splits a message pattern into literal text and `{placeholders}` (escapes stay literal). */
function parts(pattern: string): { text: string; literal: boolean }[] {
	const out: { text: string; literal: boolean }[] = [];
	const re = /\\[\\{}|]|\{[^{}]*\}/g;
	let last = 0;
	for (const match of pattern.matchAll(re)) {
		const i = match.index;
		if (i > last) out.push({ text: pattern.slice(last, i), literal: true });
		out.push({ text: match[0], literal: false });
		last = i + match[0].length;
	}
	if (last < pattern.length) out.push({ text: pattern.slice(last), literal: true });
	return out;
}

/** Accent the letters of a message pattern, keep placeholders, and pad it to ~140 % length. */
export function pseudoText(pattern: string): string {
	let visible = 0;
	const body = parts(pattern)
		.map((p) => {
			if (!p.literal) return p.text;
			visible += p.text.length;
			return [...p.text].map((ch) => ACCENTS[ch] ?? ch).join('');
		})
		.join('');
	const pad = Math.max(2, Math.ceil(visible * 0.4) - 2);
	let filler = '';
	while (filler.length < pad) filler += (filler ? ' ' : '') + FILLER;
	return `[${body} ${filler.slice(0, pad).trimEnd()}]`;
}

type Variant = { match: Record<string, string> } & Record<string, unknown>;
type MessageFile = Record<string, string | Variant[]>;

/** Pseudo-translate one message file; keys, declarations and selectors stay as they are. */
export function pseudoMessages(file: MessageFile): MessageFile {
	const out: MessageFile = {};
	for (const [key, value] of Object.entries(file)) {
		if (key === '$schema') out[key] = value;
		else if (typeof value === 'string') out[key] = pseudoText(value);
		else {
			out[key] = value.map((v) => ({
				...v,
				match: Object.fromEntries(Object.entries(v.match).map(([k, t]) => [k, pseudoText(t)]))
			}));
		}
	}
	return out;
}

/**
 * Writes a copy of the inlang project whose messages are pseudo-translated and returns its path,
 * for the Paraglide Vite plugin. Lives under node_modules/.cache (never committed or deployed).
 */
export function writePseudoProject(root: string): string {
	const out = resolve(root, 'node_modules/.cache/fahrplan-pseudo');
	rmSync(out, { recursive: true, force: true });
	mkdirSync(join(out, 'project.inlang'), { recursive: true });
	mkdirSync(join(out, 'messages'));
	const settings = JSON.parse(readFileSync(join(root, 'project.inlang/settings.json'), 'utf8')) as {
		modules: string[];
	};
	// Module paths are relative to the project's parent folder; make them absolute.
	settings.modules = settings.modules.map((m) => (m.startsWith('.') ? resolve(root, m) : m));
	writeFileSync(join(out, 'project.inlang/settings.json'), JSON.stringify(settings, null, '\t'));
	const config = readFileSync(join(root, 'project.inlang/paraglide.config.js'), 'utf8');
	const normalOutdir = `outdir: './${NORMAL_PARAGLIDE_DIR}'`;
	if (!config.includes(normalOutdir)) throw new Error(`paraglide.config.js lacks ${normalOutdir}`);
	writeFileSync(
		join(out, 'project.inlang/paraglide.config.js'),
		config.replace(normalOutdir, `outdir: './${PSEUDO_PARAGLIDE_DIR}'`)
	);
	for (const name of readdirSync(join(root, 'messages')).filter((f) => f.endsWith('.json'))) {
		const file = JSON.parse(readFileSync(join(root, 'messages', name), 'utf8')) as MessageFile;
		writeFileSync(join(out, 'messages', name), JSON.stringify(pseudoMessages(file), null, '\t'));
	}
	return join(out, 'project.inlang');
}

/**
 * Vite plugin for PSEUDO=1: imports of the normal Paraglide output resolve to the pseudo output,
 * and the client build carries a marker file so assert-not-pseudo spots it even before any
 * message is used.
 */
export function pseudoPlugin(root: string): Plugin {
	const normal = resolve(root, NORMAL_PARAGLIDE_DIR);
	const pseudo = resolve(root, PSEUDO_PARAGLIDE_DIR);
	const lib = resolve(root, 'src/lib');
	return {
		name: 'fahrplan-pseudo-locale',
		enforce: 'pre',
		resolveId(source: string, importer?: string) {
			let target: string | undefined;
			if (/^[#$]lib\//.test(source)) target = join(lib, source.slice(5));
			else if (source.startsWith('.') && importer) {
				target = resolve(dirname(importer.split('?')[0]), source);
			}
			if (!target || !target.startsWith(normal + sep)) return null;
			return pseudo + target.slice(normal.length);
		},
		generateBundle() {
			this.emitFile({ type: 'asset', fileName: '_app/pseudo-locale.txt', source: FILLER });
		}
	};
}
