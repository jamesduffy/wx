/*
 * Poppy's skeleton, as plain maths so the server's still frame and the browser's
 * animation come from the same code.
 *
 * Coordinates are "dog units", facing right, origin on the ground under her middle.
 * Legs are two bones solved backwards from where the paw should be, so a paw that
 * is on the ground stays exactly where it was put while her body passes over it.
 */

export type Point = [x: number, y: number];
/** far hind, far front, near hind, near front */
export type Feet = [Point, Point, Point, Point];

export const BONE = 34;
export const PAW_Y = -8;
const HIND: Point = [-50, -68];
const FRONT: Point = [36, -70];
const HEAD: Point = [62, -122];
const NECK: Point = [34, -84];
const TAIL: Point = [-70, -90];

export interface Body {
	y: number;
	/** degrees, positive is nose down */
	pitch: number;
	/** x the body tips around */
	pivot: number;
	headX: number;
	headY: number;
	headTilt: number;
	tail: number;
	feet: Feet;
}

export type PoseName = 'stand' | 'sit' | 'lie' | 'curl' | 'sniff' | 'bow' | 'lookup' | 'hide';

const feet = (fh: number, ff: number, nh: number, nf: number, y: number = PAW_Y): Feet => [
	[fh, y], [ff, y], [nh, y], [nf, y]
];
const standing = feet(-40, 48, -56, 34);

export const POSES: Record<PoseName, Body> = {
	stand: { y: 0, pitch: 0, pivot: 0, headX: 0, headY: 0, headTilt: 0, tail: 0, feet: standing },
	sit: { y: 40, pitch: -28, pivot: -50, headX: -6, headY: 0, headTilt: 0, tail: -62, feet: feet(-10, 46, -22, 32) },
	lie: { y: 42, pitch: 0, pivot: 0, headX: 0, headY: 2, headTilt: 0, tail: -50, feet: feet(-14, 92, -28, 78, -7) },
	curl: { y: 44, pitch: 3, pivot: 0, headX: 12, headY: 40, headTilt: 12, tail: -78, feet: feet(-8, 84, -20, 66, -6) },
	sniff: { y: 6, pitch: 9, pivot: 36, headX: 16, headY: 54, headTilt: 30, tail: 16, feet: standing },
	bow: { y: 4, pitch: 22, pivot: -50, headX: 4, headY: 12, headTilt: -20, tail: 26, feet: feet(-40, 86, -54, 74) },
	lookup: { y: 0, pitch: -5, pivot: -50, headX: -4, headY: -6, headTilt: -24, tail: 8, feet: standing },
	hide: { y: 46, pitch: 4, pivot: 0, headX: -4, headY: 46, headTilt: 6, tail: -95, feet: feet(-4, 70, -18, 56, -6) }
};

export type Gait = 'walk' | 'trot' | 'run';

export const GAITS: Record<Gait, { speed: number; stride: number; duty: number; lift: number; offsets: [number, number, number, number] }> = {
	walk: { speed: 34, stride: 50, duty: 0.68, lift: 11, offsets: [0, 0.25, 0.5, 0.75] },
	trot: { speed: 78, stride: 68, duty: 0.5, lift: 17, offsets: [0, 0.5, 0.5, 0] },
	run: { speed: 165, stride: 110, duty: 0.38, lift: 24, offsets: [0, 0.52, 0.1, 0.62] }
};

const smooth = (u: number) => u * u * (3 - 2 * u);
export const wrap = (v: number) => v - Math.floor(v);

/** Paw position, relative to standing, at a point in the stride (0..1). */
export function step(gait: Gait, phase: number): Point {
	const { stride, duty, lift } = GAITS[gait];
	const p = wrap(phase);
	const half = (stride * duty) / 2;
	// On the ground: slide backwards at exactly the speed the body goes forwards.
	if (p < duty) return [half - stride * p, 0];
	const u = (p - duty) / (1 - duty);
	return [-half + 2 * half * smooth(u), -lift * Math.sin(Math.PI * u)];
}

/** The body while moving: feet from the gait, plus bob, nod and tail. */
export function gaitBody(gait: Gait, phase: number): Body {
	const g = GAITS[gait];
	const beat = Math.sin(phase * Math.PI * 4);
	const run = gait === 'run';
	return {
		y: run ? -5 * Math.abs(Math.sin(phase * Math.PI * 2)) + 2 : -(gait === 'trot' ? 3.5 : 1.8) * Math.abs(beat),
		pitch: run ? 5 * Math.sin(phase * Math.PI * 2) : 0,
		pivot: 0,
		headX: run ? 8 : 0,
		headY: run ? 10 + 5 * Math.sin(phase * Math.PI * 2 + 1) : 2 * beat,
		headTilt: run ? 4 : beat * 2,
		tail: (run ? -18 : 4) + 10 * Math.sin(phase * Math.PI * 2),
		feet: standing.map(([x, y], i) => {
			const [dx, dy] = step(gait, phase + g.offsets[i]);
			return [x + dx, y + dy];
		}) as Feet
	};
}

export function mixBody(a: Body, b: Body, k: number): Body {
	const m = (x: number, y: number) => x + (y - x) * k;
	return {
		y: m(a.y, b.y), pitch: m(a.pitch, b.pitch), pivot: m(a.pivot, b.pivot),
		headX: m(a.headX, b.headX), headY: m(a.headY, b.headY), headTilt: m(a.headTilt, b.headTilt),
		tail: m(a.tail, b.tail),
		feet: a.feet.map(([x, y], i) => [m(x, b.feet[i][0]), m(y, b.feet[i][1])]) as Feet
	};
}

/** Two-bone solve. The joint bends backwards. Returns bone angles and where the paw lands. */
export function leg(hip: Point, target: Point) {
	const dx = target[0] - hip[0];
	const dy = target[1] - hip[1];
	const d = Math.min(BONE * 2 - 0.01, Math.max(8, Math.hypot(dx, dy)));
	const a = Math.atan2(dy, dx);
	const upper = a + Math.acos(d / (2 * BONE));
	const knee: Point = [hip[0] + BONE * Math.cos(upper), hip[1] + BONE * Math.sin(upper)];
	const foot: Point = [hip[0] + d * Math.cos(a), hip[1] + d * Math.sin(a)];
	const lower = Math.atan2(foot[1] - knee[1], foot[0] - knee[0]);
	return { hip, knee, foot, upper: (upper * 180) / Math.PI, lower: (lower * 180) / Math.PI };
}

const f = (n: number) => n.toFixed(2);
const at = ([x, y]: Point) => `translate(${f(x)} ${f(y)})`;

/** Every transform the drawing needs. */
export function solve(body: Body, lookBack = false) {
	const rad = (body.pitch * Math.PI) / 180;
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	const move = ([x, y]: Point): Point => {
		const ox = x - body.pivot;
		const oy = y + 70;
		return [body.pivot + ox * cos - oy * sin, -70 + ox * sin + oy * cos + body.y];
	};
	const hips = [move(HIND), move(FRONT), move(HIND), move(FRONT)];
	const points = hips.map((hip, i) => leg(hip, body.feet[i]));
	const legs = points.map((l) => {
		return {
			upper: `${at(l.hip)} rotate(${f(l.upper)})`,
			lower: `${at(l.knee)} rotate(${f(l.lower)})`,
			paw: at(l.foot)
		};
	});
	const base = move(HEAD);
	const head: Point = [base[0] + body.headX - (lookBack ? 16 : 0), base[1] + body.headY];
	const neck = move(NECK);
	const nx = head[0] - (lookBack ? -4 : 6) - neck[0];
	const ny = head[1] + 14 - neck[1];
	const tail = move(TAIL);
	return {
		legs,
		/** the same legs as joint positions, and the other joints, for turning her round */
		points,
		neckAt: neck,
		tailAt: tail,
		body: `translate(0 ${f(body.y)}) rotate(${f(body.pitch)} ${f(body.pivot)} -70)`,
		neck: `${at(neck)} rotate(${f((Math.atan2(ny, nx) * 180) / Math.PI)}) scale(${f(Math.hypot(nx, ny) / 50)} 1)`,
		head: `${at(head)} rotate(${f(body.headTilt)}) scale(${lookBack ? 0.66 : -0.66} 0.66)`,
		/** the face-on head is symmetrical, so it is not mirrored */
		headFront: `${at([head[0] - 8, head[1]])} rotate(${f(body.headTilt * 0.5)}) scale(0.66)`,
		headAt: head,
		tail: `${at(tail)} rotate(${f(body.tail)})`
	};
}
