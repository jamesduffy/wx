import type { Range, Record_ } from '../types';

const RANGES: Range[] = ['24h', '7d', '30d', '1y', 'all'];
export const readRange = (url: { searchParams: { get(name: string): string | null } }, fallback: Range): Range =>
	RANGES.find((r) => r === url.searchParams.get('range')) ?? fallback;

/** These records are totals for a day, so a clock time would mislead. */
export const isDailyTotal = (key: Record_['key']) => key === 'wettestDay' || key === 'mostStrikes';
