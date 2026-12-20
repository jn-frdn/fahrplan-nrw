import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCALES } from './locales';

type Variant = { declarations?: string[]; selectors?: string[]; match: Record<string, string> };
type Message = string | Variant[];

const files = Object.fromEntries(
	LOCALES.map((l) => {
		const { $schema, ...messages } = JSON.parse(
			readFileSync(`messages/${l}.json`, 'utf8')
		) as Record<string, Message>;
		void $schema;
		return [l, messages];
	})
) as Record<(typeof LOCALES)[number], Record<string, Message>>;

const en = files.en;
const keys = Object.keys(en).sort();

/** Every text a message can produce. */
const texts = (msg: Message): string[] =>
	typeof msg === 'string' ? [msg] : msg.flatMap((v) => Object.values(v.match));

/** Placeholder names used in a message: `{name}` in any text plus declared inputs. */
function placeholders(msg: Message): string[] {
	const names = new Set<string>();
	for (const t of texts(msg)) for (const [, n] of t.matchAll(/(?<!\\)\{(\w+)\}/g)) names.add(n);
	if (typeof msg !== 'string') {
		for (const d of msg.flatMap((v) => v.declarations ?? [])) {
			const input = /^input (\w+)$/.exec(d);
			if (input) names.add(input[1]);
		}
	}
	return [...names].sort();
}

describe('message files', () => {
	it('have the same keys in all seven languages', () => {
		expect(keys.length).toBeGreaterThan(200);
		for (const l of LOCALES) expect(Object.keys(files[l]).sort(), l).toEqual(keys);
	});

	it('have no empty or padded texts', () => {
		for (const l of LOCALES) {
			for (const [key, msg] of Object.entries(files[l])) {
				const all = texts(msg);
				expect(all.length, `${l}.${key}`).toBeGreaterThan(0);
				for (const t of all) {
					expect(t.trim(), `${l}.${key}`).not.toBe('');
					expect(t, `${l}.${key}`).toBe(t.trim());
				}
			}
		}
	});

	it('use the same placeholders in every language', () => {
		for (const key of keys) {
			const want = placeholders(en[key]);
			for (const l of LOCALES) expect(placeholders(files[l][key]), `${l}.${key}`).toEqual(want);
		}
	});

	it('cover every plural category each language has', () => {
		let plurals = 0;
		for (const l of LOCALES) {
			const categories = new Intl.PluralRules(l).resolvedOptions().pluralCategories;
			for (const [key, msg] of Object.entries(files[l])) {
				if (typeof msg === 'string') continue;
				for (const v of msg) {
					const local = (v.declarations ?? [])
						.map((d) => /^local (\w+) = \w+: plural$/.exec(d))
						.find(Boolean);
					if (!local) continue;
					plurals++;
					const sel = local[1];
					const position = (v.selectors ?? []).indexOf(sel);
					const covered = new Set(
						Object.keys(v.match).map((k) => k.split(', ')[position].split('=')[1])
					);
					for (const c of categories) {
						expect(covered.has(c === 'other' ? '*' : c), `${l}.${key} lacks "${c}"`).toBe(true);
					}
				}
			}
		}
		expect(plurals).toBeGreaterThan(6 * 15);
	});

	it('keep proper nouns and the contact placeholder intact', () => {
		const keep: Record<string, string[]> = {
			about_credit: ['westfalenfahrplan.de', 'NWL'],
			privacy_timetable: ['westfalenfahrplan.de', 'Nahverkehr Westfalen-Lippe'],
			privacy_csp: ['westfalenfahrplan.de'],
			privacy_hosting: ['Cloudflare'],
			privacy_location: ['📍'],
			mode_longDistance: ['ICE/IC/EC'],
			mode_longDistance_hint: ['Deutschlandticket'],
			mode_sbahn: ['S-Bahn'],
			mode_onDemand: ['AST', 'Rufbus', 'TaxiBus'],
			about_contact: ['{CONTACT_EMAIL}'],
			disruptions_search_placeholder: ['RE 6', '25']
		};
		for (const [key, words] of Object.entries(keep)) {
			for (const l of LOCALES) {
				for (const w of words) expect(texts(files[l][key]).join(' '), `${l}.${key}`).toContain(w);
			}
		}
	});

	it('address the user informally in German', () => {
		for (const [key, msg] of Object.entries(files.de)) {
			for (const t of texts(msg))
				expect(t, `de.${key}`).not.toMatch(/\b(Sie|Ihnen|Ihre?[mnrs]?)\b/);
		}
	});

	it('have exactly one context line per key', () => {
		const lines = readFileSync('messages/context.md', 'utf8')
			.split('\n')
			.map((line) => /^- `(\w+)`: \S/.exec(line)?.[1])
			.filter((k): k is string => k !== undefined);
		expect(lines.sort()).toEqual(keys);
	});
});
