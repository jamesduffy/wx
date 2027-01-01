import { describe, expect, it } from 'vitest';
import type { Current, Snapshot } from '../types';
import { niceScale, timeDomain } from './chart';
import { conditionNow } from './condition';
import { isCalm, moonName } from './format';
import { reflow } from './text';

describe('niceScale', () => {
	it('uses round ticks', () => {
		expect(niceScale(37.2, 60.4).ticks).toEqual([30, 40, 50, 60, 70]);
	});
	it('never goes below the floor', () => {
		const s = niceScale(0, 0, 0);
		expect(s.lo).toBe(0);
		expect(s.ticks.every((v) => v >= 0)).toBe(true);
	});
});

describe('timeDomain', () => {
	it('spans the whole period', () => {
		const now = 40 * 86_400_000;
		expect(timeDomain('30d', now - 3_600_000, now - 3_600_000, now)).toEqual([10 * 86_400_000, now]);
	});
});

describe('moonName', () => {
	it('keeps the principal names to about a day', () => {
		expect(moonName(0.5)).toBe('Full moon');
		expect(moonName(0.99)).toBe('New moon');
		expect(moonName(0.55)).toBe('Waning gibbous');
		expect(moonName(0.8)).toBe('Waning crescent');
		expect(moonName(0.2)).toBe('Waxing crescent');
	});
});

describe('isCalm', () => {
	it('follows the rounded figure', () => {
		expect(isCalm(0.2, 'us')).toBe(true);
		expect(isCalm(0.3, 'us')).toBe(false);
	});
});

describe('reflow', () => {
	it('joins wrapped lines and keeps bullets and paragraphs', () => {
		expect(reflow('* WHAT...Flooding\nexpected.\n* WHERE...Coast.\n\nStay\nback.')).toBe(
			'* WHAT...Flooding expected.\n* WHERE...Coast.\n\nStay back.'
		);
	});
});

describe('conditionNow', () => {
	const now = 1_000_000_000;
	const current = { time: now, rainRate: 0, solarRadiation: 700, lastStrikeTime: null } as Current;
	const snap = (c: Partial<Current>, altitude = 45) =>
		({ current: { ...current, ...c }, forecast: null, air: null, sunMoon: { sunAltitude: altitude } }) as Snapshot;
	it('estimates from sunlight and rain', () => {
		expect(conditionNow(snap({}), now)).toBe('clear');
		expect(conditionNow(snap({ solarRadiation: 150 }), now)).toBe('cloudy');
		expect(conditionNow(snap({ rainRate: 2 }), now)).toBe('rain');
	});
	it('says nothing at night without evidence', () => {
		expect(conditionNow(snap({}, -20), now)).toBeNull();
	});
});
