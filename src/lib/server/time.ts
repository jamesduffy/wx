// Local-calendar helpers for config.timeZone. All instants are epoch milliseconds.

const formatters = new Map<string, Intl.DateTimeFormat>();

function parts(t: number, timeZone: string) {
	let f = formatters.get(timeZone);
	if (!f) {
		f = new Intl.DateTimeFormat('en-US', {
			timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
			hour: '2-digit', minute: '2-digit', second: '2-digit'
		});
		formatters.set(timeZone, f);
	}
	const p: Record<string, number> = {};
	for (const { type, value } of f.formatToParts(t)) if (type !== 'literal') p[type] = Number(value);
	return p as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Offset from UTC at instant t, in ms (positive east of Greenwich). */
export function zoneOffset(t: number, timeZone: string): number {
	const p = parts(t, timeZone);
	const whole = Math.floor(t / 1000) * 1000;
	return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - whole;
}

/** Instant of local midnight for a calendar date; day/month may overflow as in Date.UTC. */
function midnightOf(year: number, month: number, day: number, timeZone: string): number {
	const utc = Date.UTC(year, month - 1, day);
	const guess = utc - zoneOffset(utc, timeZone);
	return utc - zoneOffset(guess, timeZone);
}

export function dayStart(t: number, timeZone: string): number {
	const p = parts(t, timeZone);
	return midnightOf(p.year, p.month, p.day, timeZone);
}

/** Local midnight `n` calendar days from the day containing t (days may be 23 or 25 h long). */
export function addDays(t: number, n: number, timeZone: string): number {
	const p = parts(t, timeZone);
	return midnightOf(p.year, p.month, p.day + n, timeZone);
}

export function yearStart(t: number, timeZone: string): number {
	return midnightOf(parts(t, timeZone).year, 1, 1, timeZone);
}

export const localHour = (t: number, timeZone: string) => parts(t, timeZone).hour;

export function dateLabel(t: number, timeZone: string): string {
	const p = parts(t, timeZone);
	return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
