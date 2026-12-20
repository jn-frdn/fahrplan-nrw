// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseJourneys } from '../efa/trips';
import type { Journey, Leg, Stop } from '../efa/types';
import { routeOf } from './route';

const fixture = (name: string): unknown =>
	JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));

const colourOf = (leg: Leg) => (leg.kind === 'walk' ? 'walk' : `ride:${leg.line}`);

const stop = (name: string, lat?: number, lon?: number): Stop => ({
	id: name,
	name,
	platform: '',
	cancelled: false,
	...(lat === undefined ? {} : { lat, lon }),
	depPlanned: new Date('2026-12-20T10:00:00Z'),
	arrPlanned: new Date('2026-12-20T10:10:00Z')
});

function leg(over: Partial<Leg>): Leg {
	return {
		kind: 'ride',
		mode: 'Zug',
		productClass: 13,
		line: 'RE6',
		lineId: 'x',
		tripCode: '1',
		direction: 'Köln Hbf',
		from: stop('A', 52, 8),
		to: stop('B', 51, 7),
		stops: [],
		path: [],
		notes: [],
		cancelled: false,
		...over
	};
}

describe('routeOf', () => {
	it('draws each ride and walk with start, change, end and passed-stop markers', () => {
		// [2]: RE82 to Altenbeken, change, RB84 to Paderborn Hbf.
		const j = parseJourneys(fixture('trip-hbf-paderborn-dep'))[2];
		const { lines, markers } = routeOf(j, colourOf);
		expect(lines.map((l) => [l.colour, l.dashed])).toEqual([
			['ride:RE82', false],
			['walk', true], // the platform change at Altenbeken
			['ride:RB84', false]
		]);
		expect(lines[0].path).toEqual(j.legs[0].path);
		expect(lines[1].path).toEqual(j.legs[0].transferPath);
		const named = markers.filter((m) => m.kind !== 'stop');
		expect(named.map((m) => [m.kind, m.label])).toEqual([
			['start', 'Bielefeld Hbf'],
			['change', 'Altenbeken'],
			['end', 'Paderborn Hbf']
		]);
		// Stops passed in between (not the ends of a ride) are small unlabelled dots.
		const passed = markers.filter((m) => m.kind === 'stop');
		expect(passed).toHaveLength(j.legs[0].stops.length - 2 + j.legs[1].stops.length - 2);
		expect(passed.every((m) => m.label === undefined)).toBe(true);
	});

	it('dashes walks and falls back to stop coordinates without a path', () => {
		const j: Journey = {
			interchanges: 0,
			legs: [
				leg({ kind: 'walk', from: stop('Home', 52.1, 8.1), to: stop('A', 52, 8) }),
				leg({ stops: [stop('A', 52, 8), stop('M', 51.5, 7.5), stop('B', 51, 7)] })
			]
		};
		const { lines, markers } = routeOf(j, colourOf);
		expect(lines).toEqual([
			{
				path: [
					[52.1, 8.1],
					[52, 8]
				],
				colour: 'walk',
				dashed: true
			},
			{
				path: [
					[52, 8],
					[51.5, 7.5],
					[51, 7]
				],
				colour: 'ride:RE6',
				dashed: false
			}
		]);
		// Boarding after a walk at the start is not a change.
		expect(markers.map((m) => m.kind)).toEqual(['start', 'stop', 'end']);
	});

	it('draws the walk at a change between two rides', () => {
		const footpath: [number, number][] = [
			[51, 7],
			[51.01, 7.01],
			[51.02, 7.02]
		];
		const first = leg({ line: 'S1', to: stop('B', 51, 7), transferPath: footpath });
		const second = leg({ line: 'RE6', from: stop('C', 51.02, 7.02), to: stop('D', 50, 6) });
		const withPath = routeOf({ interchanges: 1, legs: [first, second] }, colourOf).lines;
		expect(withPath[1]).toEqual({ path: footpath, colour: 'walk', dashed: true });
		expect(withPath.map((l) => l.colour)).toEqual(['ride:S1', 'walk', 'ride:RE6']);

		// No footpath from EFA, but the stops are apart: a straight walk between them.
		const bare = { ...first, transferPath: undefined };
		const straight = routeOf({ interchanges: 1, legs: [bare, second] }, colourOf).lines;
		expect(straight[1]).toEqual({
			path: [
				[51, 7],
				[51.02, 7.02]
			],
			colour: 'walk',
			dashed: true
		});

		// Same spot, or a walk leg of its own already in between: nothing extra.
		const same = leg({ line: 'RE6', from: stop('B', 51, 7), to: stop('D', 50, 6) });
		expect(routeOf({ interchanges: 1, legs: [bare, same] }, colourOf).lines).toHaveLength(2);
		const walkLeg = leg({ kind: 'walk', from: stop('B', 51, 7), to: stop('C', 51.02, 7.02) });
		const walked = routeOf({ interchanges: 1, legs: [bare, walkLeg, second] }, colourOf).lines;
		expect(walked.map((l) => l.colour)).toEqual(['ride:S1', 'walk', 'ride:RE6']);
	});

	it('leaves out what has no coordinates and stay-on-board points', () => {
		const j: Journey = {
			interchanges: 0,
			legs: [
				leg({ from: stop('A'), to: stop('B', 51, 7) }),
				leg({ kind: 'stay', from: stop('B', 51, 7), to: stop('B', 51, 7) }),
				leg({
					line: 'RE7',
					from: stop('B', 51, 7),
					to: stop('C', 50, 6),
					path: [
						[51, 7],
						[50, 6]
					]
				})
			]
		};
		const { lines, markers } = routeOf(j, colourOf);
		expect(lines.map((l) => l.colour)).toEqual(['ride:RE7']);
		expect(markers.map((m) => [m.kind, m.label])).toEqual([['end', 'C']]);
	});
});
