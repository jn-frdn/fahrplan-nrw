import { overwriteGetLocale, overwriteSetLocale } from '../paraglide/runtime.js';
import { setLocale as saveLocale, stored } from '../state/storage.svelte';
import { LOCALES, LOCALE_ORDER, isLocale, type Locale } from './locales';

export { LOCALES, LOCALE_ORDER, isLocale, type Locale };

/** Each language's name in itself, for the language picker (not translated on purpose). */
export const LOCALE_NAMES: Record<Locale, string> = {
	en: 'English',
	de: 'Deutsch',
	tr: 'Türkçe',
	ru: 'Русский',
	ar: 'العربية',
	uk: 'Українська',
	el: 'Ελληνικά'
};

/** The device's stored choice if it is one of ours, else the first browser language we have, else English. */
export function detectLocale(stored: string | undefined, browser: readonly string[]): Locale {
	if (isLocale(stored)) return stored;
	for (const tag of browser) {
		const base = tag.toLowerCase().split('-')[0];
		if (isLocale(base)) return base;
	}
	return 'en';
}

export const dirOf = (l: Locale): 'ltr' | 'rtl' => (l === 'ar' ? 'rtl' : 'ltr');

const browserLanguages = (): readonly string[] =>
	typeof navigator === 'undefined' ? [] : (navigator.languages ?? []);

/**
 * The UI language now. Reads `stored.locale` (a rune), so templates that render messages
 * update by themselves when the language changes; no reload needed.
 */
export const currentLocale = (): Locale => detectLocale(stored.locale, browserLanguages());

/** Set `<html lang dir>`; call from the root layout in an effect on currentLocale(). */
export function syncDocument(l: Locale): void {
	if (typeof document === 'undefined') return;
	document.documentElement.lang = l;
	document.documentElement.dir = dirOf(l);
}

/** Switch the UI language: remember it on the device, re-render messages, update `<html lang dir>`. */
export function applyLocale(l: Locale): void {
	saveLocale(l);
	syncDocument(l);
}

// Paraglide asks these for every message. The device store is the only source of truth: no
// extra cookie or localStorage key, so "delete all data" also forgets the language.
overwriteGetLocale(currentLocale);
overwriteSetLocale((l) => applyLocale(l));
