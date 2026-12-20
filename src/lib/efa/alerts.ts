import { plainText, sanitize } from './notes';
import { parseEfaTime } from './time';

export interface Alert {
	id: string;
	title: string;
	html: string;
	url?: string;
	lineIds: string[];
	lines: string[];
	validFrom?: Date;
	validTo?: Date;
}

type Raw = Record<string, unknown>;

function obj(v: unknown): Raw | null {
	return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null;
}

function text(v: unknown): string {
	return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

function parseAlert(raw: unknown): Alert | null {
	const info = obj(raw);
	if (!info) return null;
	const links = Array.isArray(info.infoLinks) ? info.infoLinks : [];
	const link = obj(links[0]);
	const id = text(info.id);
	const title = plainText(text(link?.title) || text(link?.urlText) || text(link?.subtitle));
	if (!id || !title) return null;
	const affected = Array.isArray(obj(info.affected)?.lines)
		? (obj(info.affected)!.lines as unknown[])
		: [];
	const lineIds: string[] = [];
	const lines: string[] = [];
	for (const l of affected) {
		const line = obj(l);
		if (!line) continue;
		const lineId = text(line.id);
		const label = text(line.number) || text(line.disassembledName) || text(line.name);
		if (lineId && !lineIds.includes(lineId)) lineIds.push(lineId);
		if (label && !lines.includes(label)) lines.push(label);
	}
	const stamps = obj(info.timestamps);
	const validity = Array.isArray(stamps?.validity) ? stamps.validity.map(obj) : [];
	const availability = obj(stamps?.availability);
	const alert: Alert = { id, title, html: sanitize(text(link?.content)), lineIds, lines };
	const url = text(link?.url);
	if (/^https?:/i.test(url)) alert.url = url;
	const from = parseEfaTime(validity[0]?.from ?? availability?.from);
	const to = parseEfaTime(validity[validity.length - 1]?.to ?? availability?.to);
	if (from) alert.validFrom = from;
	if (to) alert.validTo = to;
	return alert;
}

/** Alerts from an XML_ADDINFO_REQUEST answer (`infos.current`). Anything else gives []. */
export function parseAlertFeed(data: unknown): Alert[] {
	const current = obj(obj(data)?.infos)?.current;
	if (!Array.isArray(current)) return [];
	return current.flatMap((raw) => {
		const a = parseAlert(raw);
		return a ? [a] : [];
	});
}

/**
 * Alerts that affect one of `lineIds` and/or mention `query` (title, line numbers, text).
 * Both given: both must match. Neither given: all.
 */
export function filterAlerts(all: Alert[], lineIds: string[], query?: string): Alert[] {
	const ids = new Set(lineIds);
	const q = query?.trim().toLocaleLowerCase('de') ?? '';
	return all.filter((a) => {
		if (ids.size > 0 && !a.lineIds.some((id) => ids.has(id))) return false;
		if (q === '') return true;
		const haystack = `${a.title} ${a.lines.join(' ')} ${a.html.replace(/<[^>]*>/g, ' ')}`;
		return haystack.toLocaleLowerCase('de').includes(q);
	});
}
