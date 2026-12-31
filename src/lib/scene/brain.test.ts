import { describe, expect, it } from 'vitest';
import type { Mood } from '../types';
import { MOODS, newState, reaction, tick } from './brain';
import { BONE, GAITS, POSES, leg, solve, step, type Gait } from './rig';

function seeded(seed: number) {
	return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

describe('rig', () => {
	it('keeps a grounded paw still in the world', () => {
		for (const gait of Object.keys(GAITS) as Gait[]) {
			const { stride, duty } = GAITS[gait];
			// body advances `stride` per cycle, so body + paw must not change during stance
			const at = (p: number) => p * stride + step(gait, p)[0];
			expect(at(duty * 0.9)).toBeCloseTo(at(duty * 0.1), 6);
			expect(step(gait, duty * 0.5)[1]).toBe(0);
			expect(step(gait, duty + (1 - duty) / 2)[1]).toBeLessThan(0);
		}
	});

	it('solves legs with bones of constant length', () => {
		for (const target of [[0, -8], [30, -20], [200, 0]] as [number, number][]) {
			const l = leg([0, -68], target);
			expect(Math.hypot(l.knee[0] - l.hip[0], l.knee[1] - l.hip[1])).toBeCloseTo(BONE, 6);
			expect(Math.hypot(l.foot[0] - l.knee[0], l.foot[1] - l.knee[1])).toBeCloseTo(BONE, 1);
		}
	});

	it('produces finite transforms for every pose', () => {
		for (const pose of Object.values(POSES)) expect(JSON.stringify(solve(pose))).not.toContain('NaN');
	});
});

describe('brain', () => {
	const bounds = { min: 40, max: 360 };

	it('plays every mood for minutes without leaving the frame', () => {
		for (const mood of Object.keys(MOODS) as Mood[]) {
			const s = newState(200, 458, 0, 1, 'stand');
			const rand = seeded(mood.length + 7);
			const seen = new Set<number>();
			for (let i = 0; i < 30 * 240; i++) {
				const frame = tick(s, 1 / 30, mood, bounds, rand, 8);
				seen.add(s.last);
				expect(Number.isFinite(s.x + s.y + s.lift + frame.body.headY + frame.air)).toBe(true);
				expect(s.x).toBeGreaterThanOrEqual(bounds.min - 1);
				expect(s.x).toBeLessThanOrEqual(bounds.max + 1);
			}
			expect(seen.size).toBeGreaterThan(1);
		}
	});

	it('has a reaction to every live moment', () => {
		for (const kind of ['strike', 'rain', 'gust'] as const) {
			for (const indoors of [true, false]) expect(reaction(kind, indoors).length).toBeGreaterThan(0);
		}
	});
});
