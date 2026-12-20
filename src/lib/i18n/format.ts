import { activeOptionKeys } from '../efa/options';
import { berlinParts, minutesBetween } from '../efa/time';
import type { Mode, TripOptions } from '../efa/types';
import { m } from '../paraglide/messages.js';
import { currentLocale, type Locale } from './locale';

// Intl locale for each UI language: British English (day before month), Latin digits everywhere.
const INTL: Record<Locale, string> = {
	en: 'en-GB',
	de: 'de',
	tr: 'tr',
	ru: 'ru',
	ar: 'ar-u-nu-latn',
	uk: 'uk',
	el: 'el'
};

const dateFormats = new Map<Locale, Intl.DateTimeFormat>();

/** HH:MM in Berlin time with Latin digits, whatever the UI language or device time zone. */
export const formatTime = (d: Date): string => berlinParts(d).hm;

/** Weekday, day and month in the UI language, on the Berlin calendar, with Latin digits. */
export function formatDate(d: Date, l: Locale): string {
	let f = dateFormats.get(l);
	if (!f) {
		f = new Intl.DateTimeFormat(INTL[l], {
			timeZone: 'Europe/Berlin',
			weekday: 'short',
			day: 'numeric',
			month: 'short'
		});
		dateFormats.set(l, f);
	}
	const text = f.format(d);
	// Engines disagree on CLDR data: some write "Mon, 21 Dec", others "Mon 21 Dec". Use one form.
	return l === 'en' ? text.replace(',', '') : text;
}

const longDates = new Map<Locale, Intl.DateTimeFormat>();

/** Day, month name and year in the UI language ("20 December 2026"), with Latin digits. */
export function formatLongDate(d: Date, l: Locale): string {
	let f = longDates.get(l);
	if (!f) {
		f = new Intl.DateTimeFormat(INTL[l], {
			timeZone: 'Europe/Berlin',
			day: 'numeric',
			month: 'long',
			year: 'numeric'
		});
		longDates.set(l, f);
	}
	return f.format(d);
}

const wholeMinutes = (min: number): number => Math.max(0, Math.round(min));

/** A duration in words with the language's plurals: "19 minutes", "1 hour 5 minutes". */
export function formatDuration(min: number, l: Locale = currentLocale()): string {
	const total = wholeMinutes(min);
	if (total < 60) return m.duration_minutes({ count: total }, { locale: l });
	const hours = m.duration_hours({ count: Math.floor(total / 60) }, { locale: l });
	const rest = total % 60;
	if (rest === 0) return hours;
	const minutes = m.duration_minutes({ count: rest }, { locale: l });
	return m.duration_hours_minutes({ hours, minutes }, { locale: l });
}

/** A compact duration for cards and lists: "19 min", "1 h 25 min". */
export function formatDurationShort(min: number, l: Locale = currentLocale()): string {
	const total = wholeMinutes(min);
	if (total < 60) return m.duration_short_minutes({ count: total }, { locale: l });
	const hours = m.duration_short_hours({ count: Math.floor(total / 60) }, { locale: l });
	const rest = total % 60;
	if (rest === 0) return hours;
	const minutes = m.duration_short_minutes({ count: rest }, { locale: l });
	return m.duration_short_hours_minutes({ hours, minutes }, { locale: l });
}

/** Walking distance: metres rounded to 10 below 1 km, else km with one decimal. */
export function formatDistance(metres: number, l: Locale = currentLocale()): string {
	const dist = Math.max(0, metres);
	const km = dist >= 1000;
	return new Intl.NumberFormat(INTL[l], {
		style: 'unit',
		unit: km ? 'kilometer' : 'meter',
		unitDisplay: 'short',
		maximumFractionDigits: km ? 1 : 0
	}).format(km ? dist / 1000 : Math.round(dist / 10) * 10);
}

// "+" and "−" are bidi-weak: bare, "+3" would show as "3+" in right-to-left text. Left-to-right
// isolate (LRI … PDI) keeps the sign first in every language.
const ltr = (text: string): string => `\u2066${text}\u2069`;

/** The "+1" day marker next to an arrival on a later day, sign kept first in every language. */
export const dayMark = (days: number): string => ltr(`+${days}`);

export type DelayTone = 'ontime' | 'minor' | 'major' | 'cancelled' | 'planned';

/**
 * Text for a delay badge. `short` is visible (Latin digits, "+3" in an LTR isolate), `spoken` is the
 * screen-reader text in the UI language, `tone` picks the colour (never the only signal).
 * Up to 1 min late is on time, 2–5 minor, more major; early counts as on time.
 */
export function delayText(
	planned: Date,
	live: Date | undefined,
	cancelled: boolean,
	l: Locale = currentLocale()
): { short: string; spoken: string; tone: DelayTone } {
	const o = { locale: l };
	if (cancelled) {
		return {
			short: m.delay_cancelled({}, o),
			spoken: m.delay_cancelled_spoken({}, o),
			tone: 'cancelled'
		};
	}
	if (!live) {
		return {
			short: m.delay_planned({}, o),
			spoken: m.delay_planned_spoken({}, o),
			tone: 'planned'
		};
	}
	const d = minutesBetween(planned, live);
	const tone: DelayTone = d <= 1 ? 'ontime' : d <= 5 ? 'minor' : 'major';
	if (d === 0) return { short: m.delay_on_time({}, o), spoken: m.delay_on_time({}, o), tone };
	if (d > 0) return { short: ltr(`+${d}`), spoken: m.delay_late_spoken({ count: d }, o), tone };
	return { short: ltr(`−${-d}`), spoken: m.delay_early_spoken({ count: -d }, o), tone };
}

type Msg = (inputs: object, options: { locale: Locale }) => string;

// In the order of the options panel (and of MODES in efa/options.ts).
const SUMMARY_MODE: Record<Mode, Msg> = {
	regional: m.options_summary_mode_regional,
	longDistance: m.options_summary_mode_longDistance,
	sbahn: m.options_summary_mode_sbahn,
	tram: m.options_summary_mode_tram,
	bus: m.options_summary_mode_bus,
	onDemand: m.options_summary_mode_onDemand
};

/** One short text per option that differs from the default, for the results summary line. */
export function optionsSummary(o: TripOptions, l: Locale = currentLocale()): string[] {
	const opt = { locale: l };
	const text: Record<string, () => string> = {
		options_summary_modes: () => {
			const off = (Object.keys(SUMMARY_MODE) as Mode[])
				.filter((mode) => !o.modes[mode])
				.map((mode) => SUMMARY_MODE[mode]({}, opt));
			const modes = new Intl.ListFormat(INTL[l], { type: 'conjunction' }).format(off);
			return m.options_summary_modes({ modes }, opt);
		},
		options_summary_maxChanges: () =>
			m.options_summary_maxChanges({ count: o.maxChanges ?? 0 }, opt),
		options_summary_changeSpeed: () => m.options_summary_changeSpeed({ speed: o.changeSpeed }, opt),
		options_summary_prefer: () => m.options_summary_prefer({ prefer: o.prefer }, opt),
		options_summary_stepFree: () => m.options_summary_stepFree({}, opt)
	};
	return activeOptionKeys(o).map((key) => text[key]());
}

/**
 * Wrap data (stop names, line names, platforms) placed inside a translated sentence in Unicode
 * isolates, so "RE 6" or "Bielefeld Hbf" keep their own direction inside Arabic text. Use for
 * message parameters only; elements use <bdi> or dir="auto".
 */
export const isolate = (text: string): string => `\u2068${text}\u2069`;

/**
 * Short platform codes ("8", "12a", "B") get the "Pl." label; longer names ("Gleis 4 (U)")
 * already say what they are and stay as published.
 */
export const isShortPlatform = (platform: string): boolean => /^[0-9A-Za-z]{1,4}$/.test(platform);
