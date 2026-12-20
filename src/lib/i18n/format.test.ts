// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../efa/options';
import type { TripOptions } from '../efa/types';
import { m } from '../paraglide/messages.js';
import {
	dayMark,
	delayText,
	formatDate,
	formatDistance,
	formatDuration,
	formatDurationShort,
	formatTime,
	isolate,
	optionsSummary
} from './format';
import { LOCALES, applyLocale } from './locale';

const MONDAY_0910 = new Date('2026-12-21T08:10:00Z'); // 09:10 in Berlin (winter, UTC+1)
const NON_LATIN_DIGITS = /[٠-٩۰-۹]/;
// Signs are bidi-weak: a bare "+3" would show as "3+" inside right-to-left text.
const ltr = (s: string) => `\u2066${s}\u2069`;
const at = (min: number) => new Date(MONDAY_0910.getTime() + min * 60_000);

describe('formatTime', () => {
	it('is HH:MM in Berlin time with Latin digits in every UI language', () => {
		for (const l of LOCALES) {
			applyLocale(l);
			expect(formatTime(MONDAY_0910)).toBe('09:10');
		}
	});
	it('uses summer time and the 24-hour clock', () => {
		expect(formatTime(new Date('2026-07-01T22:30:00Z'))).toBe('00:30');
		expect(formatTime(new Date('2026-07-01T12:05:00Z'))).toBe('14:05');
	});
});

describe('formatDate', () => {
	it('gives weekday, day and month in the UI language', () => {
		expect(formatDate(MONDAY_0910, 'en')).toBe('Mon 21 Dec');
		expect(formatDate(MONDAY_0910, 'de')).toMatch(/^Mo\.?, 21\. Dez/);
		expect(formatDate(MONDAY_0910, 'ru')).toMatch(/пн.*21 дек/);
		expect(formatDate(MONDAY_0910, 'uk')).toMatch(/пн.*21 груд/);
		expect(formatDate(MONDAY_0910, 'tr')).toMatch(/21 Ara.*Pzt/);
		expect(formatDate(MONDAY_0910, 'ar')).toMatch(/الاثنين/);
	});
	it('keeps Latin digits in every language, Arabic included', () => {
		for (const l of LOCALES) {
			const s = formatDate(MONDAY_0910, l);
			expect(s).toContain('21');
			expect(s).not.toMatch(NON_LATIN_DIGITS);
		}
	});
	it('uses the Berlin calendar day', () => {
		expect(formatDate(new Date('2026-07-01T22:30:00Z'), 'en')).toBe('Thu 2 Jul');
	});
});

describe('formatDuration', () => {
	it('uses the Russian plural forms', () => {
		expect(formatDuration(21, 'ru')).toBe('21 минута');
		expect(formatDuration(22, 'ru')).toBe('22 минуты');
		expect(formatDuration(25, 'ru')).toBe('25 минут');
		expect(formatDuration(11, 'ru')).toBe('11 минут');
	});
	it('uses the Ukrainian plural forms', () => {
		expect(formatDuration(21, 'uk')).toBe('21 хвилина');
		expect(formatDuration(23, 'uk')).toBe('23 хвилини');
		expect(formatDuration(5, 'uk')).toBe('5 хвилин');
	});
	it('handles one and many in English, German and Turkish', () => {
		expect(formatDuration(1, 'en')).toBe('1 minute');
		expect(formatDuration(19, 'en')).toBe('19 minutes');
		expect(formatDuration(1, 'de')).toBe('1 Minute');
		expect(formatDuration(19, 'de')).toBe('19 Minuten');
		expect(formatDuration(19, 'tr')).toBe('19 dakika');
	});
	it('splits hours and minutes, and drops zero minutes', () => {
		expect(formatDuration(60, 'en')).toBe('1 hour');
		expect(formatDuration(125, 'en')).toBe('2 hours 5 minutes');
		expect(formatDuration(81, 'ru')).toBe('1 час 21 минута');
		expect(formatDuration(65, 'ar')).toBe('ساعة واحدة و5 دقائق');
	});
	it('follows the current UI language by default', () => {
		applyLocale('de');
		expect(formatDuration(2)).toBe('2 Minuten');
		applyLocale('en');
		expect(formatDuration(2)).toBe('2 minutes');
	});
	it('never shows a negative or fractional duration', () => {
		expect(formatDuration(-3, 'en')).toBe('0 minutes');
		expect(formatDuration(2.6, 'en')).toBe('3 minutes');
	});
});

describe('Greek plurals', () => {
	it('has only one and other, and formats minutes', () => {
		const rules = new Intl.PluralRules('el');
		expect([0, 1, 2, 5, 11, 21].map((n) => rules.select(n))).toEqual([
			'other',
			'one',
			'other',
			'other',
			'other',
			'other'
		]);
		expect(formatDuration(1, 'el')).toBe('1 λεπτό');
		expect(formatDuration(5, 'el')).toBe('5 λεπτά');
	});
});

describe('Arabic plurals', () => {
	it('has six distinct forms for 0, 1, 2, 3, 11 and 100', () => {
		const counts = [0, 1, 2, 3, 11, 100];
		const rules = new Intl.PluralRules('ar');
		expect(counts.map((n) => rules.select(n))).toEqual([
			'zero',
			'one',
			'two',
			'few',
			'many',
			'other'
		]);
		for (const msg of [m.duration_minutes, m.changes_count, m.stops_count, m.departures_count]) {
			const forms = counts.map((count) => msg({ count }, { locale: 'ar' }));
			expect(new Set(forms).size).toBe(6);
		}
		expect(m.duration_minutes({ count: 1 }, { locale: 'ar' })).toBe('دقيقة واحدة');
		expect(m.duration_minutes({ count: 2 }, { locale: 'ar' })).toBe('دقيقتان');
		expect(m.duration_minutes({ count: 3 }, { locale: 'ar' })).toBe('3 دقائق');
		expect(m.duration_minutes({ count: 11 }, { locale: 'ar' })).toBe('11 دقيقة');
	});
});

describe('formatDurationShort and formatDistance', () => {
	it('are compact, with Latin digits', () => {
		expect(formatDurationShort(19, 'en')).toBe('19 min');
		expect(formatDurationShort(85, 'en')).toBe('1 h 25 min');
		expect(formatDurationShort(120, 'de')).toMatch(/^2 Std\.?$/);
		expect(formatDistance(350, 'en')).toBe('350 m');
		expect(formatDistance(1250, 'de')).toBe('1,3 km');
		for (const l of LOCALES) {
			expect(formatDurationShort(85, l)).not.toMatch(NON_LATIN_DIGITS);
			expect(formatDistance(1250, l)).not.toMatch(NON_LATIN_DIGITS);
		}
	});
});

describe('dayMark', () => {
	it('keeps the plus sign first in right-to-left text', () => {
		expect(dayMark(1)).toBe('\u2066+1\u2069');
		expect(dayMark(2)).toBe('\u2066+2\u2069');
	});
});

describe('delayText', () => {
	it('is on time up to 1 minute late', () => {
		expect(delayText(MONDAY_0910, at(0), false, 'en')).toEqual({
			short: 'on time',
			spoken: 'on time',
			tone: 'ontime'
		});
		expect(delayText(MONDAY_0910, at(1), false, 'en')).toEqual({
			short: ltr('+1'),
			spoken: '1 minute late',
			tone: 'ontime'
		});
	});
	it('is minor from 2 to 5 minutes and major above', () => {
		expect(delayText(MONDAY_0910, at(2), false, 'en')).toEqual({
			short: ltr('+2'),
			spoken: '2 minutes late',
			tone: 'minor'
		});
		expect(delayText(MONDAY_0910, at(5), false, 'en').tone).toBe('minor');
		expect(delayText(MONDAY_0910, at(6), false, 'en')).toEqual({
			short: ltr('+6'),
			spoken: '6 minutes late',
			tone: 'major'
		});
	});
	it('says early departures in words, with the on-time tone', () => {
		expect(delayText(MONDAY_0910, at(-2), false, 'en')).toEqual({
			short: ltr('−2'),
			spoken: '2 minutes early',
			tone: 'ontime'
		});
	});
	it('keeps the sign before the number in Arabic', () => {
		expect(delayText(MONDAY_0910, at(3), false, 'ar').short).toBe('\u2066+3\u2069');
		expect(delayText(MONDAY_0910, at(-2), false, 'ar').short).toBe('\u2066−2\u2069');
	});
	it('says "planned" when there is no live time, never "on time"', () => {
		const d = delayText(MONDAY_0910, undefined, false, 'en');
		expect(d.tone).toBe('planned');
		expect(d.short).toBe('planned');
		expect(d.spoken).toBe('no live data, planned time');
	});
	it('says cancelled even when a live time exists', () => {
		expect(delayText(MONDAY_0910, at(4), true, 'en')).toEqual({
			short: 'Cancelled',
			spoken: 'cancelled',
			tone: 'cancelled'
		});
		expect(delayText(MONDAY_0910, undefined, true, 'en').tone).toBe('cancelled');
	});
	it('speaks the UI language with its plurals', () => {
		expect(delayText(MONDAY_0910, at(3), false, 'de').spoken).toBe('3 Minuten zu spät');
		expect(delayText(MONDAY_0910, at(21), false, 'ru').spoken).toBe('опаздывает на 21 минуту');
		expect(delayText(MONDAY_0910, at(22), false, 'ru').spoken).toBe('опаздывает на 22 минуты');
		expect(delayText(MONDAY_0910, at(25), false, 'uk').spoken).toBe('запізнюється на 25 хвилин');
	});
});

describe('optionsSummary', () => {
	const opts = (over: Partial<TripOptions>): TripOptions => ({
		...DEFAULT_OPTIONS,
		modes: { ...DEFAULT_OPTIONS.modes },
		...over
	});
	it('is empty for the defaults', () => {
		expect(optionsSummary(DEFAULT_OPTIONS, 'en')).toEqual([]);
	});
	it('names what differs, in the order of the options panel', () => {
		const o = opts({
			modes: { ...DEFAULT_OPTIONS.modes, bus: false, tram: false },
			maxChanges: 1,
			changeSpeed: 'slow',
			prefer: 'leastWalking',
			stepFree: true
		});
		expect(optionsSummary(o, 'en')).toEqual([
			'Without trams and buses',
			'max 1 change',
			'slow changes',
			'least walking',
			'step-free'
		]);
	});
	it('handles direct-only and several changes', () => {
		expect(optionsSummary(opts({ maxChanges: 0 }), 'en')).toEqual(['direct connections only']);
		expect(optionsSummary(opts({ maxChanges: 3 }), 'en')).toEqual(['max 3 changes']);
		expect(optionsSummary(opts({ maxChanges: 2 }), 'ru')).toEqual(['максимум 2 пересадки']);
	});
	it('uses forms that fit after "without" in each language', () => {
		const o = opts({ modes: { ...DEFAULT_OPTIONS.modes, bus: false } });
		expect(optionsSummary(o, 'de')).toEqual(['Ohne Busse']);
		expect(optionsSummary(o, 'ru')).toEqual(['Без автобусов']);
		expect(optionsSummary(o, 'uk')).toEqual(['Без автобусів']);
	});
});

describe('isolate', () => {
	it('wraps data in first-strong isolates for use inside translated sentences', () => {
		const text = m.leg_line_towards(
			{ line: isolate('RE 6'), direction: isolate('Bielefeld Hbf') },
			{ locale: 'ar' }
		);
		expect(text).toBe('\u2068RE 6\u2069 باتجاه \u2068Bielefeld Hbf\u2069');
	});
});
