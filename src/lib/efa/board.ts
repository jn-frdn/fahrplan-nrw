import { isCancelled } from './trips';
import { parseNotes } from './notes';
import { berlinParts, parseEfaTime } from './time';
import type { Note } from './types';

export interface Departure {
	planned: Date;
	live?: Date;
	line: string;
	lineId: string;
	tripCode: string;
	mode: string;
	productClass: number;
	direction: string;
	platform: string;
	platformName: string;
	stopPointId: string;
	cancelled: boolean;
	notes: Note[];
}

type Raw = Record<string, unknown>;

function obj(v: unknown): Raw | null {
	return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null;
}

function text(v: unknown): string {
	return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

export function boardParams(stopId: string, after?: Date, limit = 20): Record<string, string> {
	const params: Record<string, string> = {
		type_dm: 'stop',
		name_dm: stopId,
		mode: 'direct',
		useRealtime: '1', // without it "estimated" is just planned
		limit: String(limit)
	};
	if (after) {
		const { date, time } = berlinParts(after);
		params.itdDate = date;
		params.itdTime = time;
		params.itdDateTimeDepArr = 'dep';
	}
	return params;
}

/** Departures from a departure monitor answer; events without a planned time are skipped. */
export function parseBoard(data: unknown): Departure[] {
	const events = obj(data)?.stopEvents;
	if (!Array.isArray(events)) return [];
	const found: Departure[] = [];
	for (const item of events) {
		const event = obj(item);
		const planned = parseEfaTime(event?.departureTimePlanned);
		if (!event || !planned) continue;
		const transport = obj(event.transportation) ?? {};
		const product = obj(transport.product) ?? {};
		const location = obj(event.location) ?? {};
		const live = parseEfaTime(event.departureTimeEstimated);
		const dep: Departure = {
			planned,
			line: text(transport.disassembledName) || text(transport.number),
			lineId: text(transport.id),
			tripCode: text(obj(transport.properties)?.tripCode),
			mode: text(product.name),
			productClass: typeof product.class === 'number' ? product.class : -1,
			direction: text(obj(transport.destination)?.name),
			platform: text(obj(location.properties)?.platform),
			platformName: text(obj(location.properties)?.platformName) || text(location.disassembledName),
			stopPointId: text(location.id),
			cancelled: isCancelled(event),
			notes: [
				...parseNotes(event.infos).map((n) => ({ ...n, id: `i:${n.id}` })),
				...parseNotes(event.hints).map((n) => ({ ...n, id: `h:${n.id}` }))
			]
		};
		if (live) dep.live = live;
		found.push(dep);
	}
	return found;
}

/** Tells departures in the same minute apart. */
export function departureKey(d: Departure): string {
	return `${d.planned.toISOString()}|${d.line}|${d.direction}|${d.tripCode}`;
}

/**
 * The next page of a board: from the last shown minute again (a busy minute with more
 * departures than fit on a page isn't skipped), leaving out what was shown (`skip`).
 */
export function nextPage(shown: Departure[]): { after: Date; skip: string[] } {
	if (shown.length === 0) return { after: new Date(), skip: [] };
	const minute = (d: Departure) => Math.floor(d.planned.getTime() / 60_000);
	const last = Math.max(...shown.map(minute));
	return {
		after: new Date(last * 60_000),
		skip: shown.filter((d) => minute(d) === last).map(departureKey)
	};
}

export function applySkip(ds: Departure[], skip: string[]): Departure[] {
	const skipped = new Set(skip);
	return ds.filter((d) => !skipped.has(departureKey(d)));
}
