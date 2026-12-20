import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	applySkip,
	boardParams,
	departureKey,
	nextPage,
	parseBoard,
	type Departure
} from './board';

const fixture = (name: string): unknown =>
	JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));

const dep = (iso: string, line: string, extra: Partial<Departure> = {}): Departure => ({
	planned: new Date(iso),
	line,
	lineId: `id-${line}`,
	tripCode: '1',
	mode: 'Bus',
	productClass: 5,
	direction: 'Ziel',
	platform: '',
	platformName: '',
	stopPointId: 'de:05711:5500',
	cancelled: false,
	notes: [],
	...extra
});

describe('parseBoard', () => {
	const ds = parseBoard(fixture('dm-bielefeld-hbf'));

	it('parses every event of the fixture', () => {
		expect(ds).toHaveLength(10);
		expect(ds[0]).toMatchObject({
			line: '3',
			lineId: 'owl:31003: :H:6_0',
			tripCode: '216',
			mode: 'Stadtbahn',
			productClass: 3,
			direction: 'Bielefeld, Babenhausen Süd',
			platform: '82',
			stopPointId: 'de:05711:5500:82:82',
			cancelled: false
		});
		expect(ds[0].planned.toISOString()).toBe('2026-12-18T23:13:00.000Z');
	});

	it('has live time only when departureTimeEstimated exists', () => {
		expect(ds[0].live?.toISOString()).toBe('2026-12-18T23:13:00.000Z');
		expect(ds[1].live).toBeUndefined();
	});

	it('reads the platform from location.properties.platform', () => {
		expect(ds[1].platform).toBe('1');
	});

	it('collects hints as notes', () => {
		expect(ds[1].notes.map((n) => n.title)).toEqual([
			'Linie RB73: Fahrkartenautomat im Zug',
			'Linie RB73: Klimaanlage',
			'Linie RB73: Teilstrecke nur 2.Kl.'
		]);
		expect(ds[0].notes).toEqual([]);
	});

	it('detects cancelled events', () => {
		const data = {
			stopEvents: [
				{
					departureTimePlanned: '2026-12-18T10:00:00Z',
					realtimeStatus: ['MONITORED', 'TRIP_CANCELLED']
				},
				{ departureTimePlanned: '2026-12-18T10:01:00Z', isCancelled: true },
				{ departureTimePlanned: '2026-12-18T10:02:00Z' }
			]
		};
		expect(parseBoard(data).map((d) => d.cancelled)).toEqual([true, true, false]);
	});

	it('copes with other fixtures and odd answers', () => {
		expect(parseBoard(fixture('dm-koeln-hbf')).length).toBeGreaterThan(0);
		expect(parseBoard(fixture('dm-unknown-stop'))).toEqual([]);
		expect(parseBoard(null)).toEqual([]);
		expect(parseBoard({})).toEqual([]);
		expect(parseBoard('<html>nope</html>')).toEqual([]);
		expect(parseBoard({ stopEvents: [null, 4, {}, { departureTimePlanned: 'x' }] })).toEqual([]);
	});
});

describe('boardParams', () => {
	it('asks for the next departures now', () => {
		expect(boardParams('de:05711:5500')).toEqual({
			type_dm: 'stop',
			name_dm: 'de:05711:5500',
			mode: 'direct',
			useRealtime: '1',
			limit: '20'
		});
	});

	it('pages from a Berlin time', () => {
		expect(boardParams('s', new Date('2026-12-18T23:13:00Z'), 5)).toMatchObject({
			itdDate: '20181219'.replace('2018', '2026').replace('19', '19'),
			itdTime: '0013',
			itdDateTimeDepArr: 'dep',
			limit: '5'
		});
	});
});

describe('nextPage / applySkip', () => {
	const shown = [
		dep('2026-12-18T10:00:30Z', 'A'),
		dep('2026-12-18T10:01:00Z', 'B'),
		dep('2026-12-18T10:01:20Z', 'C'),
		dep('2026-12-18T10:01:40Z', 'D')
	];

	it('pages from the last minute and skips what was shown in it', () => {
		const { after, skip } = nextPage(shown);
		expect(after.toISOString()).toBe('2026-12-18T10:01:00.000Z');
		expect(skip).toEqual(shown.slice(1).map(departureKey));
	});

	it('removes the skipped departures from the next page', () => {
		const { skip } = nextPage(shown);
		const next = [
			...shown.slice(1),
			dep('2026-12-18T10:01:50Z', 'E'),
			dep('2026-12-18T10:02:00Z', 'F')
		];
		expect(applySkip(next, skip).map((d) => d.line)).toEqual(['E', 'F']);
	});

	it('tells same-minute departures apart', () => {
		expect(new Set(shown.map(departureKey)).size).toBe(4);
	});

	it('handles an empty board', () => {
		expect(nextPage([]).skip).toEqual([]);
	});
});
