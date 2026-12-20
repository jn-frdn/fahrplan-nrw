import { parentStop } from './places';
import { berlinParts } from './time';
import { parsePath, parseStop } from './trips';
import type { Stop } from './types';

type Raw = Record<string, unknown>;

function obj(v: unknown): Raw | null {
	return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null;
}

export function rideParams(src: {
	lineId: string;
	stopPointId: string;
	tripCode: string;
	planned: Date;
}): Record<string, string> {
	const { date, time } = berlinParts(src.planned);
	return {
		line: src.lineId,
		stop: src.stopPointId,
		tripCode: src.tripCode,
		date,
		time,
		tStOTType: 'all',
		useRealtime: '1'
	};
}

/** The asked stop in a stop list: by ID, else by its parent stop (and planned time, if given). */
function findStop(stops: Stop[], id: string, planned?: Date): number {
	const byId = stops.findIndex((s) => s.id === id);
	if (byId >= 0) return byId;
	const parent = parentStop(id);
	return stops.findIndex((s) => {
		if (parentStop(s.id) !== parent) return false;
		if (!planned) return true;
		const at = s.depPlanned ?? s.arrPlanned;
		return at?.getTime() === planned.getTime();
	});
}

/** A vehicle's stops (with live times), its path, and the index of `stopPointId` (-1: absent). */
export function parseRide(
	data: unknown,
	stopPointId?: string,
	planned?: Date
): { stops: Stop[]; path: [number, number][]; currentIndex: number } {
	const leg = obj(obj(data)?.leg);
	const raw = Array.isArray(leg?.stopSequence) ? leg.stopSequence : [];
	const stops = raw.flatMap((s) => {
		const r = obj(s);
		return r ? [parseStop(r)] : [];
	});
	return {
		stops,
		path: parsePath(leg?.coords),
		currentIndex: stopPointId ? findStop(stops, stopPointId, planned) : -1
	};
}
