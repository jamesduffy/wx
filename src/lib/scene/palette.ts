import type { Condition, DayPart } from '../types';

/** Colour helper. Everything is resolved to hex so resvg (share cards) sees plain attributes. */
export type Tone = (hex: string) => string;

export function mix(a: string, b: string, k: number): string {
	const pa = parseInt(a.slice(1), 16);
	const pb = parseInt(b.slice(1), 16);
	const ch = (s: number) =>
		Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
	return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}

const light: Record<DayPart, [string, number]> = {
	day: ['#ffffff', 0],
	golden: ['#ffa04a', 0.14],
	dawn: ['#b0639a', 0.18],
	dusk: ['#6a3f94', 0.24],
	night: ['#2b2f86', 0.46]
};

export const isGrey = (c: Condition) =>
	c === 'cloudy' || c === 'rain' || c === 'drizzle' || c === 'storm' || c === 'snow' || c === 'fog';

/** Tone for scenery and, at a gentler strength, for Poppy so she stays the brightest thing. */
export function toneFor(dayPart: DayPart, condition: Condition, strength = 1): Tone {
	const [tint, k] = light[dayPart];
	const grey = isGrey(condition) ? 0.14 : 0;
	return (hex) => mix(mix(hex, '#56606e', grey * strength), tint, k * strength);
}

export function skyColors(dayPart: DayPart, condition: Condition): [string, string, string] {
	const base: Record<DayPart, [string, string, string]> = {
		day: ['#2f86d6', '#62bdf0', '#c9effb'],
		golden: ['#4f7fc4', '#a9a8dc', '#ffd08a'],
		dawn: ['#5358ac', '#b183c4', '#ffc0a0'],
		dusk: ['#37327e', '#8a5aa8', '#ff9a7c'],
		night: ['#171a56', '#27327e', '#4a5cac']
	};
	const over: Partial<Record<Condition, [string, string, string]>> = {
		cloudy: ['#5c7696', '#8ba6c2', '#cfdde8'],
		drizzle: ['#557090', '#7f9cba', '#c0d3e0'],
		rain: ['#415a7e', '#627fa3', '#9fb8cb'],
		storm: ['#2a2c58', '#484c7c', '#7f7ea6'],
		fog: ['#69809a', '#9cafc2', '#dbe4ea'],
		snow: ['#6380a8', '#96aecd', '#e2edf7'],
		haze: ['#8c6660', '#c09070', '#f4cc96']
	};
	const o = over[condition];
	if (!o) return base[dayPart];
	const [tint, k] = light[dayPart];
	const amount = dayPart === 'night' ? 0.68 : k;
	return o.map((c) => mix(c, tint, amount)) as [string, string, string];
}
