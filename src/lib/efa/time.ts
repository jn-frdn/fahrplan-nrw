// Berlin time helpers. Every time shown or requested is Europe/Berlin,
// whatever time zone the device is set to.

const HOUR_MS = 3_600_000;

const formatter = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Europe/Berlin',
	hourCycle: 'h23',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit'
});

type Wall = { y: string; mo: string; d: string; h: string; mi: string };

function wall(d: Date): Wall {
	const p: Record<string, string> = {};
	for (const part of formatter.formatToParts(d)) p[part.type] = part.value;
	return { y: p.year, mo: p.month, d: p.day, h: p.hour, mi: p.minute };
}

/** Parse an EFA UTC ISO string; anything else gives null. */
export function parseEfaTime(value: unknown): Date | null {
	if (typeof value !== 'string' || value === '') return null;
	const ms = Date.parse(value);
	return Number.isNaN(ms) ? null : new Date(ms);
}

export function berlinParts(d: Date): { date: string; time: string; ymd: string; hm: string } {
	const w = wall(d);
	return {
		date: `${w.y}${w.mo}${w.d}`,
		time: `${w.h}${w.mi}`,
		ymd: `${w.y}-${w.mo}-${w.d}`,
		hm: `${w.h}:${w.mi}`
	};
}

/** Berlin wall-clock to instant. Ambiguous autumn times give the first occurrence. */
export function fromBerlin(ymd: string, hm: string): Date {
	const [y, mo, d] = ymd.split('-').map(Number);
	const [h, mi] = hm.split(':').map(Number);
	const guess = Date.UTC(y, mo - 1, d, h, mi);
	// Berlin is UTC+1 or UTC+2; try both and keep the instants that show the wanted wall time.
	const wanted = `${ymd} ${hm}`;
	const matches = [2 * HOUR_MS, HOUR_MS]
		.map((off) => new Date(guess - off))
		.filter((c) => {
			const p = berlinParts(c);
			return `${p.ymd} ${p.hm}` === wanted;
		});
	if (matches.length > 0) return matches[0];
	// Non-existent time (skipped hour in spring): shift forward by the gap.
	return new Date(guess - HOUR_MS);
}

/** Berlin calendar days from base to d. */
export function dayOffset(base: Date, d: Date): number {
	const day = (x: Date) => {
		const [y, mo, dd] = berlinParts(x).ymd.split('-').map(Number);
		return Date.UTC(y, mo - 1, dd);
	};
	return Math.round((day(d) - day(base)) / 86_400_000);
}

export function minutesBetween(a: Date, b: Date): number {
	return Math.round((b.getTime() - a.getTime()) / 60_000);
}
