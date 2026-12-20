// What the connection map draws for a journey: one line per ride or walk (as shown in the
// timeline, stay-on-board rides merged), the walks between rides at a change, and markers for
// start, changes, end and stops passed.
import { steps } from '../efa/trips';
import type { Journey, Leg, Stop } from '../efa/types';
import type { MapLine, MapMarker } from './style';

type Point = [number, number];

const at = (s: Stop): Point | null =>
	s.lat !== undefined && s.lon !== undefined ? [s.lat, s.lon] : null;

const known = (points: (Point | null)[]): Point[] => points.filter((p): p is Point => p !== null);

/** The leg's own path, else its stops' coordinates, else its two ends. */
function pathOf(leg: Leg): Point[] {
	if (leg.path.length >= 2) return leg.path;
	const viaStops = known(leg.stops.map(at));
	return viaStops.length >= 2 ? viaStops : known([at(leg.from), at(leg.to)]);
}

/** A straight walk between two stops whose coordinates differ, else null. */
function changeWalk(from: Stop, to: Stop): Point[] | null {
	const [a, b] = [at(from), at(to)];
	return a && b && (a[0] !== b[0] || a[1] !== b[1]) ? [a, b] : null;
}

function marker(s: Stop, kind: MapMarker['kind'], label?: string): MapMarker[] {
	const p = at(s);
	return p ? [{ lat: p[0], lon: p[1], kind, ...(label === undefined ? {} : { label }) }] : [];
}

export function routeOf(
	j: Journey,
	colourOf: (leg: Leg) => string
): { lines: MapLine[]; markers: MapMarker[] } {
	const all = steps(j);
	const lines: MapLine[] = [];
	all.forEach((leg, i) => {
		if (leg.kind !== 'ride' && leg.kind !== 'walk') return;
		lines.push({ path: pathOf(leg), colour: colourOf(leg), dashed: leg.kind === 'walk' });
		const next = all[i + 1];
		if (leg.kind !== 'ride' || next?.kind !== 'ride') return;
		// A change straight from ride to ride: EFA's footpath if it sent one, else a straight
		// line where the two stops are apart (another platform or a stop across the road).
		const walk = leg.transferPath ?? changeWalk(leg.to, next.from);
		if (walk) lines.push({ path: walk, colour: colourOf({ ...leg, kind: 'walk' }), dashed: true });
	});
	const drawn = lines.filter((l) => l.path.length >= 2);

	const first = j.legs[0];
	const last = j.legs[j.legs.length - 1];
	const markers: MapMarker[] = [...marker(first.from, 'start', first.from.name)];
	let rodeBefore = false;
	all.forEach((leg, i) => {
		if (leg.kind !== 'ride') return;
		// Boarding after an earlier ride is a change; staying on board (a 'stay' step) is not.
		if (rodeBefore && all[i - 1]?.kind !== 'stay') {
			markers.push(...marker(leg.from, 'change', leg.from.name));
		}
		for (const s of leg.stops.slice(1, -1)) markers.push(...marker(s, 'stop'));
		rodeBefore = true;
	});
	markers.push(...marker(last.to, 'end', last.to.name));
	return { lines: drawn, markers };
}
