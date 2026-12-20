import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	PSEUDO_BUILD_DIR,
	PSEUDO_MARKER,
	PSEUDO_PARAGLIDE_DIR,
	pseudoMessages,
	pseudoPlugin,
	pseudoText,
	writePseudoProject
} from './pseudo-locale';

const ASCII_LETTER = /[A-Za-z]/;

describe('pseudoText', () => {
	it('accents every letter and grows the text by about 40 %', () => {
		const out = pseudoText('Search without options');
		expect(out).not.toMatch(ASCII_LETTER);
		expect(out.length).toBeGreaterThanOrEqual(Math.ceil('Search without options'.length * 1.4));
		expect(out.startsWith('[Šéáŕçĥ ŵíţĥóúţ óþţíóñš ')).toBe(true);
		expect(out.endsWith(']')).toBe(true);
	});
	it('keeps placeholders, escapes and non-Latin scripts', () => {
		const out = pseudoText('Write to {CONTACT_EMAIL}, not \\{this\\}. Привет');
		expect(out).toContain('{CONTACT_EMAIL}');
		expect(out).toContain('\\{ţĥíš\\}');
		expect(out).toContain('Привет');
	});
	it('pads even very short texts', () => {
		expect(pseudoText('Pl.').length).toBeGreaterThan('Pl.'.length + 2);
	});
});

describe('pseudoMessages', () => {
	it('changes only the texts of simple and plural messages', () => {
		const plural = [
			{
				declarations: ['input count', 'local countPlural = count: plural'],
				selectors: ['countPlural'],
				match: { 'countPlural=one': '{count} stop', 'countPlural=*': '{count} stops' }
			}
		];
		const out = pseudoMessages({
			$schema: 'https://inlang.com/schema/inlang-message-format',
			plan_search: 'Search',
			stops_count: plural
		});
		expect(out.$schema).toBe('https://inlang.com/schema/inlang-message-format');
		expect(out.plan_search).toMatch(/^\[Šéáŕçĥ /);
		const [v] = out.stops_count as typeof plural;
		expect(v.declarations).toEqual(plural[0].declarations);
		expect(v.selectors).toEqual(['countPlural']);
		expect(Object.keys(v.match)).toEqual(['countPlural=one', 'countPlural=*']);
		expect(v.match['countPlural=one']).toMatch(/^\[\{count\} šţóþ /);
	});
});

describe('writePseudoProject', () => {
	it('compiles into its own Paraglide folder, never the normal one', () => {
		const project = writePseudoProject(process.cwd());
		const config = readFileSync(join(project, 'paraglide.config.js'), 'utf8');
		expect(config).toContain(`outdir: './${PSEUDO_PARAGLIDE_DIR}'`);
		expect(config).not.toMatch(/outdir: '\.\/src\/lib\/paraglide'/);
		const en = JSON.parse(readFileSync(join(project, '../messages/en.json'), 'utf8')) as {
			nav_plan: string;
		};
		expect(en.nav_plan).toMatch(/^\[Þĺáñ /);
		expect(PSEUDO_BUILD_DIR).toBe('build-pseudo');
	});
});

describe('pseudoPlugin', () => {
	type Resolve = (source: string, importer?: string) => string | null;
	const plugin = pseudoPlugin(process.cwd()) as unknown as { resolveId: Resolve };
	const lib = resolve('src/lib');
	it('points imports of the normal messages at the pseudo ones', () => {
		expect(plugin.resolveId('../paraglide/messages.js', join(lib, 'i18n/format.ts'))).toBe(
			resolve(PSEUDO_PARAGLIDE_DIR, 'messages.js')
		);
		expect(plugin.resolveId('#lib/paraglide/runtime.js', join(lib, 'i18n/locale.ts'))).toBe(
			resolve(PSEUDO_PARAGLIDE_DIR, 'runtime.js')
		);
	});
	it('leaves every other import alone', () => {
		expect(plugin.resolveId('../efa/time', join(lib, 'i18n/format.ts'))).toBeNull();
		expect(plugin.resolveId('svelte', join(lib, 'i18n/format.ts'))).toBeNull();
	});
});

describe('assert-not-pseudo', () => {
	const run = (dir: string) => {
		try {
			execFileSync(process.execPath, ['scripts/assert-not-pseudo.mjs', dir], { stdio: 'pipe' });
			return 0;
		} catch (e) {
			return (e as { status: number }).status;
		}
	};
	const site = (files: Record<string, string>) => {
		const dir = mkdtempSync(join(tmpdir(), 'fahrplan-site-'));
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(join(dir, name, '..'), { recursive: true });
			writeFileSync(join(dir, name), text);
		}
		return dir;
	};
	it('passes a normal build', () => {
		expect(
			run(site({ 'index.html': '<p>Plan</p>', '_app/a.js': 'export const x = "Plan";' }))
		).toBe(0);
	});
	it('fails a build that contains pseudo messages, anywhere', () => {
		expect(
			run(site({ 'index.html': '<p>Plan</p>', '_app/deep/a.js': `"[Þĺáñ ${PSEUDO_MARKER}]"` }))
		).toBe(1);
	});
	it('fails when there is no build at all', () => {
		expect(run(join(tmpdir(), 'fahrplan-no-such-build'))).toBe(1);
	});
});
