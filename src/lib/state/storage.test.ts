// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place } from '../efa/types';
import {
	LIMITS,
	STORAGE_KEY,
	addRecent,
	clearAll,
	defaultStored,
	dismissNotice,
	exportJson,
	importJson,
	load,
	movePlace,
	rememberLines,
	removePlace,
	removeRecent,
	renamePlace,
	setLocale,
	setOptions,
	save,
	saveStop,
	savePlace,
	saveTrip,
	storageStatus,
	stored,
	type Stored
} from './storage.svelte';

const place = (n: number, over: Partial<Place> = {}): Place => ({
	id: `de:05711:${n}`,
	name: `Stop ${n}`,
	lat: 52.03,
	lon: 8.53,
	kind: 'stop',
	...over
});

beforeEach(() => {
	vi.restoreAllMocks();
	localStorage.clear();
	clearAll();
	storageStatus.works = true;
});

describe('load', () => {
	it('gives defaults with no data', () => {
		expect(load()).toEqual(defaultStored());
	});
	it('gives defaults for broken JSON', () => {
		localStorage.setItem(STORAGE_KEY, '{not json');
		expect(load()).toEqual(defaultStored());
	});
	it('gives defaults for an older or newer version', () => {
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 0, recentLines: ['x'] }));
		expect(load()).toEqual(defaultStored());
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2 }));
		expect(load()).toEqual(defaultStored());
	});
	it('replaces invalid fields by defaults and keeps valid ones', () => {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				v: 1,
				recentPlaces: [
					place(1),
					{ id: 5 },
					place(2, { kind: 'bogus' as never }),
					place(3, { lat: NaN })
				],
				savedStops: 'nope',
				options: { modes: { bus: false, tram: 'yes' }, maxChanges: 9, stepFree: true },
				locale: '<script>'
			})
		);
		const s = load();
		expect(s.recentPlaces).toEqual([place(1)]);
		expect(s.savedStops).toEqual([]);
		expect(s.options.modes.bus).toBe(false);
		expect(s.options.modes.tram).toBe(true);
		expect(s.options.maxChanges).toBeNull();
		expect(s.options.stepFree).toBe(true);
		expect(s.locale).toBeUndefined();
	});
	it('survives getItem throwing', () => {
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('denied');
		});
		expect(load()).toEqual(defaultStored());
		expect(storageStatus.works).toBe(false);
	});
});

describe('saving', () => {
	it('persists to localStorage', () => {
		addRecent(place(1));
		expect(
			(JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { recentPlaces: Place[] }).recentPlaces
		).toEqual([place(1)]);
		expect(load().recentPlaces).toEqual([place(1)]);
	});
	it('does not throw when setItem throws, and keeps state in memory', () => {
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new DOMException('full', 'QuotaExceededError');
		});
		expect(() => addRecent(place(1))).not.toThrow();
		expect(() => save({ ...defaultStored(), recentLines: ['a'] })).not.toThrow();
		expect(stored.recentLines).toEqual(['a']);
		expect(storageStatus.works).toBe(false);
	});
	it('never remembers a coordinate place (the device location) as recent', () => {
		addRecent(place(1));
		addRecent(place(2, { id: '8.53270:52.02930:WGS84[dd.ddddd]', kind: 'coord' }));
		expect(stored.recentPlaces.map((p) => p.id)).toEqual([place(1).id]);
		expect(localStorage.getItem(STORAGE_KEY)).not.toContain('WGS84');
	});
	it('caps recents at 10, newest first, without duplicates', () => {
		for (let i = 1; i <= 12; i++) addRecent(place(i));
		addRecent(place(5));
		expect(stored.recentPlaces).toHaveLength(LIMITS.recentPlaces);
		expect(stored.recentPlaces[0].id).toBe(place(5).id);
		expect(stored.recentPlaces.filter((p) => p.id === place(5).id)).toHaveLength(1);
		expect(stored.recentPlaces.map((p) => p.id)).not.toContain(place(1).id);
	});
	it('refuses the 31st saved place', () => {
		for (let i = 0; i < 30; i++) expect(savePlace(`p${i}`, place(i))).toEqual({ ok: true });
		expect(savePlace('one more', place(99))).toEqual({ ok: false, reason: 'full' });
		expect(stored.savedPlaces).toHaveLength(30);
	});
	it('says invalid (not full) for a place or label it cannot keep', () => {
		const invalid = { ok: false, reason: 'invalid' };
		expect(savePlace('', place(1))).toEqual(invalid);
		expect(savePlace('   ', place(1))).toEqual(invalid);
		expect(savePlace('x'.repeat(301), place(1))).toEqual(invalid);
		expect(savePlace('ok', { ...place(1), lat: 99 })).toEqual(invalid);
		expect(saveStop({ ...place(1), id: '' })).toEqual(invalid);
		expect(saveTrip(place(1), { ...place(2), kind: 'nope' } as never)).toEqual(invalid);
		expect(stored.savedPlaces).toHaveLength(0);
		expect(stored.savedTrips).toHaveLength(0);
	});
	it('keeps a coordinate end in a trip only once it is a saved, named place', () => {
		const here = place(1, { id: '8.53300:52.02900:WGS84[dd.ddddd]', kind: 'coord' });
		expect(saveTrip(here, place(2))).toEqual({ ok: false, reason: 'invalid' });
		expect(saveTrip(place(2), here)).toEqual({ ok: false, reason: 'invalid' });
		expect(stored.savedTrips).toHaveLength(0);
		expect(localStorage.getItem(STORAGE_KEY) ?? '').not.toContain('WGS84');
		expect(savePlace('Home', here)).toEqual({ ok: true });
		expect(saveTrip(here, place(2))).toEqual({ ok: true });
		expect(stored.savedTrips[0].from.id).toBe(here.id);
	});
	it('trims a saved place label', () => {
		expect(savePlace('  Work  ', place(1))).toEqual({ ok: true });
		expect(stored.savedPlaces[0].label).toBe('Work');
	});
	it('limits stops to 12 and trips to 20, ignoring duplicates', () => {
		for (let i = 0; i < 12; i++) saveStop(place(i));
		expect(saveStop(place(0))).toEqual({ ok: true });
		expect(saveStop(place(50))).toEqual({ ok: false, reason: 'full' });
		for (let i = 0; i < 20; i++) saveTrip(place(i), place(i + 100));
		expect(saveTrip(place(0), place(100))).toEqual({ ok: true });
		expect(saveTrip(place(70), place(71))).toEqual({ ok: false, reason: 'full' });
		expect(stored.savedStops).toHaveLength(12);
		expect(stored.savedTrips).toHaveLength(20);
	});
	it('moves and removes saved places, ignoring bad indices', () => {
		savePlace('a', place(1));
		savePlace('b', place(2));
		savePlace('c', place(3));
		movePlace(0, 2);
		expect(stored.savedPlaces.map((p) => p.label)).toEqual(['b', 'c', 'a']);
		movePlace(0, 9);
		removePlace(-1);
		expect(stored.savedPlaces).toHaveLength(3);
		removePlace(1);
		expect(stored.savedPlaces.map((p) => p.label)).toEqual(['b', 'a']);
	});
	it('renames a saved place, trimming the name; refuses empty, too long or bad indices', () => {
		savePlace('a', place(1));
		savePlace('b', place(2));
		expect(renamePlace(1, '  Work  ')).toBe(true);
		expect(stored.savedPlaces.map((p) => p.label)).toEqual(['a', 'Work']);
		expect((JSON.parse(localStorage.getItem(STORAGE_KEY)!) as Stored).savedPlaces[1].label).toBe(
			'Work'
		);
		expect(renamePlace(0, '   ')).toBe(false);
		expect(renamePlace(0, 'x'.repeat(301))).toBe(false);
		expect(renamePlace(2, 'Nope')).toBe(false);
		expect(renamePlace(-1, 'Nope')).toBe(false);
		expect(renamePlace(0.5, 'Nope')).toBe(false);
		expect(stored.savedPlaces.map((p) => p.label)).toEqual(['a', 'Work']);
	});
	it('removes a recent place, ignoring bad indices', () => {
		addRecent(place(1));
		addRecent(place(2));
		addRecent(place(3));
		removeRecent(1);
		expect(stored.recentPlaces.map((p) => p.id)).toEqual(['de:05711:3', 'de:05711:1']);
		expect((JSON.parse(localStorage.getItem(STORAGE_KEY)!) as Stored).recentPlaces).toHaveLength(2);
		removeRecent(5);
		removeRecent(-1);
		expect(stored.recentPlaces).toHaveLength(2);
	});
	it('remembers at most 50 lines, newest first, unique', () => {
		rememberLines(Array.from({ length: 60 }, (_, i) => `l${i}`));
		rememberLines(['l59', 'new']);
		expect(stored.recentLines).toHaveLength(50);
		expect(stored.recentLines.slice(0, 2)).toEqual(['l59', 'new']);
		expect(new Set(stored.recentLines).size).toBe(50);
	});
});

describe('setOptions and setLocale', () => {
	it('setOptions persists to localStorage', () => {
		setOptions({ ...defaultStored().options, prefer: 'leastWalking', maxChanges: 2 });
		expect(stored.options.prefer).toBe('leastWalking');
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { options: Stored['options'] };
		expect(saved.options.prefer).toBe('leastWalking');
		expect(saved.options.maxChanges).toBe(2);
		expect(load().options.prefer).toBe('leastWalking');
	});
	it('setOptions stores cleaned values for invalid fields', () => {
		setOptions({
			...defaultStored().options,
			maxChanges: 7 as never,
			changeSpeed: 'warp' as never,
			stepFree: 'yes' as never
		});
		expect(stored.options).toEqual(defaultStored().options);
		expect(load().options).toEqual(defaultStored().options);
	});
	it('setLocale persists, and rejects an unknown locale keeping the previous one', () => {
		setLocale('tr');
		expect(load().locale).toBe('tr');
		setLocale('xx');
		setLocale('<script>');
		expect(stored.locale).toBe('tr');
		expect(load().locale).toBe('tr');
		setLocale(undefined);
		expect(load().locale).toBeUndefined();
	});
});

describe('first-visit notice', () => {
	it('is unseen by default, and dismissing persists inside the versioned state', () => {
		expect(stored.noticeSeen).toBeUndefined();
		dismissNotice();
		expect(stored.noticeSeen).toBe(true);
		const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
		expect(raw.v).toBe(1);
		expect(raw.noticeSeen).toBe(true);
		expect(load().noticeSeen).toBe(true);
	});
	it('loads older saves without the field as unseen and ignores a bad value', () => {
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, locale: 'de' }));
		expect(load().noticeSeen).toBeUndefined();
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, noticeSeen: 'yes' }));
		expect(load().noticeSeen).toBeUndefined();
	});
	it('stays dismissed in memory when storage fails, and "delete all" shows it again', () => {
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('full');
		});
		dismissNotice();
		expect(stored.noticeSeen).toBe(true);
		expect(storageStatus.works).toBe(false);
		vi.restoreAllMocks();
		clearAll();
		expect(stored.noticeSeen).toBeUndefined();
	});
});

describe('export and import', () => {
	it('round-trips', () => {
		savePlace('Home', place(1));
		saveStop(place(2));
		saveTrip(place(1), place(2));
		rememberLines(['a']);
		setOptions({ ...stored.options, stepFree: true });
		const json = exportJson();
		clearAll();
		expect(stored.savedPlaces).toEqual([]);
		expect(importJson(json)).toEqual({ ok: true });
		expect(exportJson()).toBe(json);
		expect(load().savedTrips).toHaveLength(1);
	});
	it('rejects other versions and garbage', () => {
		expect(importJson('{"v":2}')).toEqual({ ok: false, reason: 'version' });
		expect(importJson('nope')).toEqual({ ok: false, reason: 'invalid' });
		expect(importJson('[]')).toEqual({ ok: false, reason: 'invalid' });
		expect(importJson('{}')).toEqual({ ok: false, reason: 'invalid' });
	});
	it('does not change the state when an import fails', () => {
		addRecent(place(1));
		importJson('{"v":2}');
		expect(stored.recentPlaces).toHaveLength(1);
	});
	it('clearAll removes the stored key', () => {
		addRecent(place(1));
		clearAll();
		expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
		expect(stored.recentPlaces).toEqual([]);
	});
});
