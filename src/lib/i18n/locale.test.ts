// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { locales as paraglideLocales } from '../paraglide/runtime.js';
import { m } from '../paraglide/messages.js';
import { STORAGE_KEY, clearAll, setLocale, stored } from '../state/storage.svelte';
import {
	LOCALES,
	LOCALE_ORDER,
	LOCALE_NAMES,
	applyLocale,
	currentLocale,
	detectLocale,
	dirOf,
	syncDocument
} from './locale';

beforeEach(() => {
	localStorage.clear();
	clearAll();
	document.documentElement.lang = 'en';
	document.documentElement.dir = 'ltr';
});

describe('LOCALES', () => {
	it('lists the seven UI languages, the same as the inlang project', () => {
		const settings = JSON.parse(readFileSync('project.inlang/settings.json', 'utf8')) as {
			locales: string[];
			baseLocale: string;
		};
		expect([...LOCALES]).toEqual(['en', 'de', 'tr', 'ru', 'ar', 'uk', 'el']);
		expect(settings.locales).toEqual([...LOCALES]);
		expect([...paraglideLocales]).toEqual([...LOCALES]);
		expect(settings.baseLocale).toBe('en');
	});
	it('shows the picker in display order without changing LOCALES', () => {
		expect([...LOCALE_ORDER]).toEqual(['de', 'en', 'el', 'tr', 'ar', 'uk', 'ru']);
		expect([...LOCALE_ORDER].sort()).toEqual([...LOCALES].sort());
	});
	it('names every language in itself', () => {
		expect(Object.keys(LOCALE_NAMES).sort()).toEqual([...LOCALES].sort());
		expect(LOCALE_NAMES.de).toBe('Deutsch');
		expect(LOCALE_NAMES.ar).toBe('العربية');
		expect(LOCALE_NAMES.el).toBe('Ελληνικά');
	});
});

describe('detectLocale', () => {
	it('takes the first browser language we have, by its base tag', () => {
		expect(detectLocale(undefined, ['uk-UA', 'ru'])).toBe('uk');
		expect(detectLocale(undefined, ['fr-FR', 'de-AT', 'en'])).toBe('de');
		expect(detectLocale(undefined, ['AR-eg'])).toBe('ar');
		expect(detectLocale(undefined, ['el-GR', 'en'])).toBe('el');
	});
	it('falls back to English', () => {
		expect(detectLocale(undefined, ['fr'])).toBe('en');
		expect(detectLocale(undefined, [])).toBe('en');
	});
	it('prefers the stored choice over the browser', () => {
		expect(detectLocale('tr', ['de-DE', 'en'])).toBe('tr');
	});
	it('ignores a stored value that is not one of ours', () => {
		expect(detectLocale('fr', ['ru-RU'])).toBe('ru');
		expect(detectLocale('', ['ru-RU'])).toBe('ru');
	});
});

describe('dirOf', () => {
	it('is rtl only for Arabic', () => {
		expect(dirOf('ar')).toBe('rtl');
		for (const l of LOCALES.filter((x) => x !== 'ar')) expect(dirOf(l)).toBe('ltr');
	});
});

describe('applyLocale', () => {
	it('saves the choice on the device and sets <html lang dir>', () => {
		applyLocale('ar');
		expect(stored.locale).toBe('ar');
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { locale?: string };
		expect(saved.locale).toBe('ar');
		expect(document.documentElement.lang).toBe('ar');
		expect(document.documentElement.dir).toBe('rtl');
		applyLocale('de');
		expect(document.documentElement.lang).toBe('de');
		expect(document.documentElement.dir).toBe('ltr');
	});
	it('switches the messages without a reload', () => {
		applyLocale('de');
		expect(currentLocale()).toBe('de');
		expect(m.nav_departures()).toBe('Abfahrten');
		applyLocale('uk');
		expect(m.nav_departures()).toBe('Відправлення');
	});
	it('keeps no locale key of its own in storage (delete-all removes the choice)', () => {
		applyLocale('ru');
		expect(Object.keys(localStorage)).toEqual([STORAGE_KEY]);
		clearAll();
		expect(stored.locale).toBeUndefined();
	});
});

describe('currentLocale', () => {
	it('follows the stored choice, then the browser', () => {
		setLocale('tr');
		expect(currentLocale()).toBe('tr');
		setLocale(undefined);
		expect(currentLocale()).toBe(detectLocale(undefined, navigator.languages));
	});
});

describe('syncDocument', () => {
	it('writes lang and dir', () => {
		syncDocument('ar');
		expect(document.documentElement.getAttribute('lang')).toBe('ar');
		expect(document.documentElement.getAttribute('dir')).toBe('rtl');
	});
});
