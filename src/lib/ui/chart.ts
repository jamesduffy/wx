import type { Range } from '../types';

const HOUR = 3_600_000;
const SPAN: Record<Exclude<Range, 'all'>, number> = { '24h': 24 * HOUR, '7d': 168 * HOUR, '30d': 720 * HOUR, '1y': 8760 * HOUR };

/** Round y-axis bounds and ticks. `floor`/`ceil` are hard limits such as 0 or 100 %. */
export function niceScale(min: number, max: number, floor = -Infinity, ceil = Infinity) {
	if (max - min < 1e-6) {
		max += 0.5;
		min -= 0.5;
	}
	if (min < floor) {
		max += floor - min;
		min = floor;
	}
	const raw = (max - min) / 3;
	const power = 10 ** Math.floor(Math.log10(raw));
	const step = power * [1, 2, 2.5, 5, 10].find((m) => m * power >= raw - 1e-12)!;
	const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) + (Math.round(step / power * 10) === 25 && power < 10 ? 1 : 0);
	const lo = Math.max(floor, Math.floor(min / step + 1e-9) * step);
	const hi = Math.min(ceil, Math.ceil(max / step - 1e-9) * step);
	const ticks: number[] = [];
	for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step / 1000; v += step) ticks.push(Number(v.toFixed(6)));
	return { lo, hi, ticks, digits };
}

/** The x-axis covers the whole chosen period, however little of it has data. */
export function timeDomain(range: Range, first: number, last: number, now: number): [number, number] {
	const end = Math.max(now, last);
	if (range === 'all') return [Math.min(first, end - 24 * HOUR), end];
	return [Math.min(first, end - SPAN[range]), end];
}

export function timeTicks(t0: number, t1: number, count: number): number[] {
	return Array.from({ length: count }, (_, i) => t0 + ((t1 - t0) * i) / (count - 1));
}

export function timeTickLabel(t: number, span: number, timeZone: string): string {
	const options: Intl.DateTimeFormatOptions =
		span <= 36 * HOUR
			? { hour: 'numeric' }
			: span > 300 * 24 * HOUR
				? { month: 'short', year: '2-digit' }
				: { month: 'short', day: 'numeric' };
	// Hour labels sit on the nearest whole hour.
	const at = span <= 36 * HOUR ? Math.round(t / HOUR) * HOUR : t;
	const label = new Intl.DateTimeFormat('en-US', { ...options, timeZone }).format(at);
	// "Dec 24" would read as a day of the month.
	return options.year ? label.replace(' ', ' ’') : label;
}
