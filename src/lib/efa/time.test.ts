import { describe, expect, it } from 'vitest';
import { berlinParts, dayOffset, fromBerlin, minutesBetween, parseEfaTime } from './time';

describe('berlinParts', () => {
	it('formats winter time (UTC+1)', () => {
		expect(berlinParts(new Date('2026-12-21T08:10:00Z'))).toEqual({
			date: '20261221',
			time: '0910',
			ymd: '2026-12-21',
			hm: '09:10'
		});
	});
	it('rolls over to the next Berlin day in summer time (UTC+2)', () => {
		const p = berlinParts(new Date('2026-07-01T22:30:00Z'));
		expect(p.hm).toBe('00:30');
		expect(p.date).toBe('20260702');
		expect(p.ymd).toBe('2026-07-02');
		expect(p.time).toBe('0030');
	});
});

describe('fromBerlin', () => {
	it('resolves after spring-forward', () => {
		expect(fromBerlin('2026-03-29', '03:30').toISOString()).toBe('2026-03-29T01:30:00.000Z');
	});
	it('resolves before spring-forward', () => {
		expect(fromBerlin('2026-03-29', '01:30').toISOString()).toBe('2026-03-29T00:30:00.000Z');
	});
	it('picks the first occurrence of an ambiguous autumn time', () => {
		expect(fromBerlin('2026-10-25', '02:30').toISOString()).toBe('2026-10-25T00:30:00.000Z');
	});
	it('resolves ordinary winter and summer times', () => {
		expect(fromBerlin('2026-12-21', '09:10').toISOString()).toBe('2026-12-21T08:10:00.000Z');
		expect(fromBerlin('2026-07-02', '00:30').toISOString()).toBe('2026-07-01T22:30:00.000Z');
	});
	it('round-trips through berlinParts', () => {
		const d = fromBerlin('2026-10-25', '03:15');
		expect(berlinParts(d).hm).toBe('03:15');
	});
});

describe('minutesBetween', () => {
	it('counts real elapsed minutes across the autumn switch', () => {
		expect(minutesBetween(new Date('2026-10-25T01:30:00Z'), new Date('2026-10-25T02:30:00Z'))).toBe(
			60
		);
	});
	it('counts real elapsed minutes across the spring switch', () => {
		expect(
			minutesBetween(fromBerlin('2026-03-29', '01:30'), fromBerlin('2026-03-29', '03:30'))
		).toBe(60);
	});
	it('rounds to the nearest minute', () => {
		expect(minutesBetween(new Date('2026-01-01T10:00:00Z'), new Date('2026-01-01T10:01:40Z'))).toBe(
			2
		);
	});
});

describe('dayOffset', () => {
	it('counts Berlin calendar days, not 24 h blocks', () => {
		expect(dayOffset(new Date('2026-12-21T22:00:00Z'), new Date('2026-12-21T23:30:00Z'))).toBe(1);
	});
	it('is 0 within the same Berlin day', () => {
		expect(dayOffset(new Date('2026-12-21T08:00:00Z'), new Date('2026-12-21T20:00:00Z'))).toBe(0);
	});
	it('is negative for earlier days and right across DST switches', () => {
		expect(dayOffset(fromBerlin('2026-03-30', '10:00'), fromBerlin('2026-03-28', '10:00'))).toBe(
			-2
		);
		expect(dayOffset(fromBerlin('2026-10-24', '23:00'), fromBerlin('2026-10-26', '00:30'))).toBe(2);
	});
});

describe('parseEfaTime', () => {
	it('parses ISO strings', () => {
		expect(parseEfaTime('2026-12-21T08:10:00Z')?.toISOString()).toBe('2026-12-21T08:10:00.000Z');
	});
	it('returns null for missing or invalid input', () => {
		expect(parseEfaTime(undefined)).toBeNull();
		expect(parseEfaTime(null)).toBeNull();
		expect(parseEfaTime('')).toBeNull();
		expect(parseEfaTime('garbage')).toBeNull();
		expect(parseEfaTime(12345)).toBeNull();
	});
});
