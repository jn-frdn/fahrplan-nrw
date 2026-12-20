// The seven UI languages. A leaf module (no imports) so that both locale.ts and
// state/storage.svelte.ts can use it without an import cycle; app code imports it via locale.ts.
// Must match project.inlang/settings.json (a test checks it).
export const LOCALES = ['en', 'de', 'tr', 'ru', 'ar', 'uk', 'el'] as const;

export type Locale = (typeof LOCALES)[number];

export const isLocale = (v: unknown): v is Locale =>
	typeof v === 'string' && (LOCALES as readonly string[]).includes(v);

/** Order in the language pickers (display only; LOCALES order is not used for detection). */
export const LOCALE_ORDER: readonly Locale[] = ['de', 'en', 'el', 'tr', 'ar', 'uk', 'ru'];
