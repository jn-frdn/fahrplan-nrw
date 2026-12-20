// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { filterAlerts, parseAlertFeed } from './alerts';

const feed: unknown = JSON.parse(readFileSync('tests/fixtures/addinfo-trimmed.json', 'utf8'));
const all = parseAlertFeed(feed);

describe('parseAlertFeed', () => {
	it('parses the trimmed recorded feed', () => {
		expect(all).toHaveLength(30);
		const a = all[0];
		expect(a.id).toBe('BGS-ems-47585');
		expect(a.title).toMatch(/^Linie 370 - Haltestellenverlegung/);
		expect(a.html).toContain('Von-Waldthausen-Straße');
		expect(a.url).toMatch(/^https:\/\/ems-web\.westfalenfahrplan\.de\//);
		expect(a.lines).toContain('370');
		expect(a.lineIds).toContain('bgs:34370: :R:');
		expect(a.validFrom?.toISOString()).toBe('2026-04-01T01:00:00.000Z');
		expect(a.validTo?.toISOString()).toBe('2027-01-06T22:00:00.000Z');
	});

	it('gives [] for malformed input', () => {
		expect(parseAlertFeed(null)).toEqual([]);
		expect(parseAlertFeed({})).toEqual([]);
		expect(parseAlertFeed('<html>')).toEqual([]);
		expect(parseAlertFeed({ infos: { current: [null, {}, { id: 'x' }] } })).toEqual([]);
	});

	it('keeps the title plain text', () => {
		const [a] = parseAlertFeed({
			infos: { current: [{ id: 'x', infoLinks: [{ title: 'Bus &amp; Bahn <b>Sperrung</b>' }] }] }
		});
		expect(a.title).toBe('Bus & Bahn Sperrung');
	});

	it('sanitises html and drops unsafe urls', () => {
		const [a] = parseAlertFeed({
			infos: {
				current: [
					{
						id: 'x',
						infoLinks: [{ title: 'T', url: 'javascript:1', content: '<img src=x onerror=1>ok' }]
					}
				]
			}
		});
		expect(a.html).toBe('ok');
		expect(a.url).toBeUndefined();
	});
});

describe('filterAlerts', () => {
	it('filters by line id', () => {
		const out = filterAlerts(all, ['bgs:34370: :R:']);
		expect(out.length).toBeGreaterThan(0);
		expect(out.every((a) => a.lineIds.includes('bgs:34370: :R:'))).toBe(true);
		expect(out.length).toBeLessThan(all.length);
	});

	it('filters by text, ignoring case', () => {
		const out = filterAlerts(all, [], 'haltestellenverlegung');
		expect(out.length).toBeGreaterThan(0);
		expect(out.every((a) => /haltestellenverlegung/i.test(a.title + a.html))).toBe(true);
	});

	it('returns everything without a filter and nothing for no match', () => {
		expect(filterAlerts(all, [])).toHaveLength(30);
		expect(filterAlerts(all, ['no:such:line'])).toEqual([]);
		expect(filterAlerts(all, [], 'zzzzqqqq')).toEqual([]);
	});
});
