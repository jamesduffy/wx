/*
 * What Poppy does. A mood has a handful of activities; each is a short script of
 * steps (go somewhere, hold a pose, jump). Runs only in the browser, after the
 * still frame has been drawn.
 */
import type { Mood } from '../types';
import type { Face } from './PoppyHead.svelte';
import { GAITS, POSES, gaitBody, mixBody, type Body, type Gait, type PoseName } from './rig';
import { turnBody, yawAt, type Yaw } from './turn';
import { FAR_Y, NEAR_Y, SPOTS, depthScale } from './world';

export type Fx = 'splash' | 'shake' | 'breath' | 'zzz' | 'dream' | 'bark';
export type Toy = 'ball' | 'butterfly' | 'leaf' | 'flake';

interface Look {
	view?: 'side' | 'front';
	face?: Face;
	lookBack?: boolean;
	/** motion layered on the pose */
	move?: 'pant' | 'shake' | 'wag' | 'twitch' | 'paddle';
	fx?: Fx;
}

export type Step =
	| ({ kind: 'go'; x: number; y: number; gait: Gait; nose?: boolean; toy?: Toy } & Look)
	| ({ kind: 'pose'; pose: PoseName; time: number; toy?: Toy } & Look)
	| ({ kind: 'jump'; x: number; y: number; time: number; height: number; lift?: number; toy?: Toy } & Look);

/** seconds to come about, by what she is about to do */
export const TURN_TIME = { walk: 0.9, trot: 0.7, run: 0.55 };

export interface Bounds { min: number; max: number }
interface Ctx { rand: () => number; bounds: Bounds; x: number; y: number }

type Script = (c: Ctx) => Step[];

const between = (c: Ctx, a: number, b: number) => a + c.rand() * (b - a);
const spot = (c: Ctx, x = between(c, c.bounds.min, c.bounds.max), y = between(c, FAR_Y + 26, NEAR_Y)) => ({
	x: Math.min(c.bounds.max, Math.max(c.bounds.min, x)),
	y
});
/** somewhere a decent walk away */
const away = (c: Ctx) => {
	const mid = (c.bounds.min + c.bounds.max) / 2;
	return spot(c, c.x > mid ? between(c, c.bounds.min, mid - 20) : between(c, mid + 20, c.bounds.max));
};

const go = (to: { x: number; y: number }, gait: Gait = 'walk', extra: Look & { nose?: boolean; toy?: Toy } = {}): Step =>
	({ kind: 'go', gait, ...to, ...extra });
const hold = (pose: PoseName, time: number, extra: Look & { toy?: Toy } = {}): Step => ({ kind: 'pose', pose, time, ...extra });
const hop = (to: { x: number; y: number }, height: number, extra: Look & { lift?: number; toy?: Toy; time?: number } = {}): Step =>
	({ kind: 'jump', time: 0.55, height, ...to, ...extra });

const happy: Look = { view: 'front', face: 'grin' };

const wander: Script = (c) => [go(away(c), 'walk'), hold('stand', between(c, 0.8, 2), { move: 'wag' }), hold('lookup', 1.2)];
const sniff: Script = (c) => {
	const to = away(c);
	return [go(to, 'walk', { nose: true }), hold('sniff', between(c, 1.2, 2.4), { move: 'wag' }), hold('stand', 0.8, happy)];
};
const flop: Script = (c) => [go(away(c), 'walk'), hold('sit', 0.8), hold('lie', between(c, 4, 7), { ...happy, move: 'wag' }), hold('sit', 1)];
const sit: Script = (c) => [go(spot(c), 'walk'), hold('sit', between(c, 2.5, 4), { ...happy, move: 'wag' }), hold('sit', 1.5, { lookBack: true })];
const zoomies: Script = (c) => [
	hold('bow', 0.9, { face: 'grin', move: 'wag' }),
	go(spot(c, c.bounds.max), 'run', { face: 'grin' }),
	go(spot(c, c.bounds.min), 'run', { face: 'grin' }),
	go(spot(c, c.bounds.max - 40), 'run', { face: 'grin' }),
	hold('bow', 0.6, { face: 'grin', move: 'wag' }),
	go(spot(c), 'trot', { face: 'grin' }),
	hold('lie', 3, { ...happy, move: 'pant' })
];
const chase = (toy: 'ball' | 'butterfly' | 'leaf'): Script => (c) => {
	const a = away(c);
	const b = spot(c, a.x > 200 ? a.x - between(c, 90, 180) : a.x + between(c, 90, 180));
	return [
		hold('lookup', 0.8, { toy }),
		go(a, toy === 'butterfly' ? 'trot' : 'run', { face: 'grin', toy }),
		hop(a, toy === 'butterfly' ? 46 : 22, { face: 'grin', toy }),
		hold('bow', 0.8, { face: 'grin', move: 'wag', toy }),
		go(b, 'trot', { face: 'grin', toy }),
		hop(b, 24, { face: 'grin', toy }),
		hold('sit', 1.6, { ...happy, move: 'pant' })
	];
};
const splash: Script = (c) => {
	const p = SPOTS.puddles[c.rand() < 0.5 ? 0 : 1];
	const to = spot(c, p.x, p.y);
	return [
		go(spot(c, to.x - 70, to.y), 'trot'),
		hop(to, 40, { face: 'grin', fx: 'splash' }),
		hop(to, 28, { face: 'grin', fx: 'splash' }),
		hop(to, 34, { face: 'grin', fx: 'splash' }),
		hold('stand', 0.9, { ...happy, move: 'wag' })
	];
};
const shakeOff: Script = (c) => [go(spot(c), 'walk'), hold('stand', 1.4, { move: 'shake', face: 'sleep', fx: 'shake' }), hold('stand', 1, happy)];
const flakes: Script = (c) => {
	const a = spot(c);
	return [go(a, 'trot', { fx: 'breath' }), hold('lookup', 1.4, { toy: 'flake' }), hop(a, 40, { face: 'grin', toy: 'flake' }), hold('lookup', 1, { toy: 'flake' }), hop(a, 30, { face: 'grin' }), hold('sit', 1.5, happy)];
};
const windy: Script = (c) => [go(spot(c), 'walk'), hold('lookup', 1.5, { face: 'calm' }), hold('sit', 2.5, { ...happy, move: 'wag' }), hold('stand', 1, { lookBack: true })];
const listen: Script = () => [hold('stand', 1.6, { lookBack: true }), hold('stand', 1.2, happy), hold('sniff', 1.5)];
const pool: Script = (c) => [
	go(spot(c, SPOTS.pool.x - 60, SPOTS.pool.y), 'walk', { move: 'pant', face: 'grin' }),
	hop(SPOTS.pool, 34, { lift: 8, fx: 'splash' }),
	hold('sit', 5, { ...happy, move: 'paddle', fx: 'splash' }),
	hop(spot(c, SPOTS.pool.x - 70, SPOTS.pool.y), 30, { fx: 'splash' }),
	hold('stand', 1.3, { move: 'shake', face: 'sleep', fx: 'shake' })
];
const shade: Script = (c) => [
	go(spot(c, SPOTS.shade.x + between(c, -10, 30), SPOTS.shade.y), 'walk', { face: 'grin' }),
	hold('sit', 0.8),
	hold('lie', between(c, 6, 9), { ...happy, move: 'pant' })
];
const brisk: Script = (c) => [
	go(away(c), 'trot', { fx: 'breath' }),
	go(away(c), 'trot', { fx: 'breath' }),
	hold('bow', 0.8, { face: 'grin', move: 'wag', fx: 'breath' }),
	hold('stand', 1.4, { ...happy, fx: 'breath' })
];

/* indoors */
const toChair = (c: Ctx): Step[] => [
	go(spot(c, SPOTS.chair.x - 74, SPOTS.chair.y), 'walk'),
	hop({ x: SPOTS.chair.x - 6, y: SPOTS.chair.y }, 38, { lift: 18 })
];
const offChair = (c: Ctx): Step => hop(spot(c, SPOTS.chair.x - 80, SPOTS.chair.y), 24);
const chair: Script = (c) => [...toChair(c), hold('lie', between(c, 6, 10), { view: 'front', face: 'calm' }), hold('lie', 1.5, { face: 'sleep' }), offChair(c)];
const peek: Script = (c) => [
	...toChair(c),
	hold('sit', 2.5, { lookBack: false }),
	hold('hide', 2.2),
	hold('lie', 1.6),
	hold('sit', 2, { view: 'front' }),
	offChair(c)
];
const watch: Script = (c) => [go(spot(c, SPOTS.window.x - 30, FAR_Y + 14), 'walk'), hold('sit', between(c, 3, 5)), hold('lookup', 1.5), hold('stand', 1, { lookBack: true })];
const toy: Script = (c) => {
	const a = away(c);
	return [go(a, 'trot', { toy: 'ball', face: 'grin' }), hold('bow', 1, { toy: 'ball', face: 'grin', move: 'wag' }), hop(a, 26, { toy: 'ball', face: 'grin' }), hold('lie', 3.5, { ...happy, move: 'wag', toy: 'ball' })];
};
/** no walking to, and hopping onto, a bed she is already in */
const onBed = (c: Ctx): Step[] =>
	Math.hypot(c.x - SPOTS.bed.x, c.y - SPOTS.bed.y) < 8
		? []
		: [go(spot(c, SPOTS.bed.x, SPOTS.bed.y), 'walk'), hop(SPOTS.bed, 12, { lift: 6 })];
const sleep: Script = (c) => [
	...onBed(c),
	hold('curl', between(c, 8, 14), { face: 'sleep', fx: 'zzz' }),
	hold('curl', 3, { face: 'sleep', move: 'twitch', fx: 'dream' }),
	hold('curl', between(c, 6, 10), { face: 'sleep', fx: 'zzz' })
];
const stir: Script = (c) => [...onBed(c), hold('curl', 6, { face: 'sleep', fx: 'zzz' }), hold('lie', 1.8, { face: 'calm' }), hold('curl', 8, { face: 'sleep', fx: 'zzz' })];

export const MOODS: Record<Mood, Script[]> = {
	nice: [zoomies, chase('ball'), chase('butterfly'), flop, sniff, sit, wander],
	breezy: [chase('leaf'), windy, chase('leaf'), zoomies, sniff, wander],
	cool: [wander, sniff, chase('ball'), sit, brisk],
	hot: [shade, pool, shade, pool, sit],
	cold: [brisk, sniff, brisk, sit, zoomies],
	snow: [flakes, zoomies, flakes, sniff, brisk],
	fog: [sniff, listen, sniff, wander],
	rain: [splash, splash, shakeOff, wander, sniff],
	storm: [peek, peek, chair, watch],
	'rainy-night': [chair, watch, chair],
	'poor-air': [toy, chair, toy, watch, flop],
	alert: [chair, watch, peek],
	night: [sleep, sleep, stir]
};

/** Short interruptions for live events. */
export function reaction(kind: 'strike' | 'rain' | 'gust', indoors: boolean): Step[] {
	if (kind === 'strike') {
		return indoors
			? [hold('hide', 2.4), hold('lie', 1.2), hold('sit', 1.2)]
			: [hold('bow', 0.25, { fx: 'bark' }), hold('sit', 0.3), hold('lookup', 1.4, { fx: 'bark' }), hold('stand', 0.8, { lookBack: true })];
	}
	if (kind === 'rain') {
		return indoors
			? [hold('sit', 2.5)]
			: [hold('lookup', 1.4), hold('stand', 1.3, { move: 'shake', face: 'sleep', fx: 'shake' })];
	}
	return [hold('lookup', 1.2), hold('stand', 1, { lookBack: true })];
}

export interface State {
	x: number;
	y: number;
	/** height above the floor, for chairs, beds and pools */
	lift: number;
	facing: 1 | -1;
	/** progress of a turn-around, 0..1; 1 when not turning */
	turn: number;
	/** the pose she was in when the turn began */
	turnFrom: Body;
	phase: number;
	time: number;
	stepTime: number;
	queue: Step[];
	last: number;
	body: Body;
	moving: number;
	from: { x: number; y: number; lift: number };
}

export function newState(x: number, y: number, lift: number, facing: 1 | -1, pose: PoseName, first: Step[] = []): State {
	return { x, y, lift, facing, turn: 1, turnFrom: POSES[pose], phase: 0, time: 0, stepTime: 0, queue: first, last: -1, body: POSES[pose], moving: 0, from: { x, y, lift } };
}

/** What the drawing needs after a tick, beyond the body itself. */
export interface Frame {
	body: Body;
	view: 'side' | 'front';
	face: Face;
	lookBack: boolean;
	/** extra height while jumping */
	air: number;
	/** how far round she is, while turning */
	yaw: Yaw | null;
	/** the little arc a turn walks, in ground units: along her old heading, and towards us */
	arc: { x: number; y: number };
	/** extra ear flap, degrees */
	ears: number;
	fx: Fx | null;
	toy: Toy | null;
}

export function tick(s: State, dt: number, mood: Mood, bounds: Bounds, rand: () => number, wind: number): Frame {
	s.time += dt;
	if (!s.queue.length) {
		const list = MOODS[mood];
		let i = Math.floor(rand() * list.length);
		if (i === s.last) i = (i + 1) % list.length;
		s.last = i;
		s.queue = list[i]({ rand, bounds, x: s.x, y: s.y });
		s.stepTime = 0;
	}
	const cur = s.queue[0];
	const x = Math.min(bounds.max, Math.max(bounds.min, 'x' in cur ? cur.x : s.x));
	if (s.stepTime === 0) s.from = { x: s.x, y: s.y, lift: s.lift };
	s.stepTime += dt;

	let target: Body = POSES.stand;
	let air = 0;
	let done = false;
	let moving = 0;
	const dx = x - s.x;
	// Turn round before setting off the other way.
	const want = cur.kind !== 'pose' && Math.abs(dx) > 6 ? (dx > 0 ? 1 : -1) : s.facing;
	if (want !== s.facing && s.turn >= 1) {
		s.turn = 0;
		s.turnFrom = s.body;
	}
	let yaw: Yaw | null = null;
	let arc = { x: 0, y: 0 };
	if (s.turn < 1) {
		const gait = cur.kind === 'go' ? cur.gait : 'trot';
		s.turn = Math.min(1, s.turn + dt / TURN_TIME[gait]);
		s.stepTime = 0.0001;
		if (s.turn < 1) {
			yaw = yawAt(s.turn);
			const swing = Math.sin(Math.PI * s.turn);
			arc = { x: s.facing * 12 * swing, y: 10 * swing };
			target = turnBody(s.turnFrom, s.turn);
		} else {
			// Now it is the same picture as standing the other way round.
			s.facing = -s.facing as 1 | -1;
			s.body = POSES.stand;
			s.moving = 0;
			s.phase = 0;
		}
	} else if (cur.kind === 'go') {
		const g = GAITS[cur.gait];
		const dy = cur.y - s.y;
		const dist = Math.hypot(dx, dy);
		const speed = g.speed * Math.min(1, 0.35 + s.stepTime * 2.5);
		const travel = Math.min(dist, speed * dt);
		if (dist > 0.5) {
			s.x += (dx / dist) * travel;
			s.y += (dy / dist) * travel;
		}
		// Legs are driven by ground covered, not by the clock, so paws don't skate.
		s.phase += travel / (g.stride * depthScale(s.y));
		s.lift += (0 - s.lift) * Math.min(1, dt * 8);
		done = dist <= travel + 0.5;
		moving = 1;
		target = gaitBody(cur.gait, s.phase);
		if (cur.nose) {
			const n = POSES.sniff;
			target = { ...target, headX: n.headX, headY: n.headY + 2 * Math.sin(s.time * 9), headTilt: n.headTilt };
		}
	} else if (cur.kind === 'jump') {
		const u = Math.min(1, s.stepTime / cur.time);
		s.x = s.from.x + (x - s.from.x) * u;
		s.y = s.from.y + (cur.y - s.from.y) * u;
		s.lift = s.from.lift + ((cur.lift ?? 0) - s.from.lift) * u;
		air = cur.height * 4 * u * (1 - u);
		const tuck = Math.sin(Math.PI * u);
		target = {
			...POSES.stand,
			pitch: -16 * Math.cos(Math.PI * u) * tuck,
			headTilt: -8 * tuck,
			tail: 24 * tuck,
			feet: POSES.stand.feet.map(([fx, fy], i) => [fx + (i % 2 ? 18 : -18) * tuck, fy - 20 * tuck]) as Body['feet']
		};
		done = u >= 1;
	} else {
		target = POSES[cur.pose];
		done = s.stepTime >= cur.time;
	}

	// Ease between poses; while striding, follow the gait exactly once blended in.
	s.moving += ((moving ? 1 : 0) - s.moving) * Math.min(1, dt * 9);
	const k = yaw || (moving && s.moving > 0.9) ? 1 : 1 - Math.exp(-dt * (cur.kind === 'jump' ? 22 : 9));
	s.body = mixBody(s.body, target, k);

	let body = s.body;
	const t = s.time;
	const move = cur.move;
	const breath = Math.sin(t * (move === 'pant' ? 13 : 2.2));
	body = { ...body, y: body.y + breath * (move === 'pant' ? 1.3 : 0.7), headY: body.headY + breath * (move === 'pant' ? 1.8 : 0.6) };
	let ears = Math.sin(t * (6 + wind)) * Math.min(26, Math.max(0, wind - 2) * 3.2);
	if (moving) ears += Math.sin(s.phase * Math.PI * 4) * (cur.kind === 'go' && cur.gait === 'run' ? 16 : 6);
	if (move === 'wag') body = { ...body, tail: body.tail + 22 * Math.sin(t * 14) };
	if (move === 'shake') {
		const w = Math.sin(t * 34);
		body = { ...body, pitch: body.pitch + 6 * w, headTilt: body.headTilt - 16 * w, headX: body.headX + 4 * w, tail: body.tail - 30 * w };
		ears = 38 * w;
	}
	if (move === 'twitch') {
		const jerk = Math.max(0, Math.sin(t * 11)) * (Math.sin(t * 2.3) > 0 ? 1 : 0);
		body = { ...body, tail: body.tail + 18 * jerk, feet: body.feet.map(([fx, fy], i) => [fx + (i % 2 ? 7 : 0) * jerk, fy - (i % 2 ? 5 : 0) * jerk]) as Body['feet'] };
		ears = 8 * jerk;
	}
	if (move === 'paddle') {
		body = { ...body, tail: body.tail + 20 * Math.sin(t * 9), feet: body.feet.map(([fx, fy], i) => [fx, fy - (i === 3 ? Math.max(0, Math.sin(t * 7)) * 18 : 0)]) as Body['feet'] };
	}

	const blink = cur.face !== 'sleep' && t % 4.3 < 0.13;
	const frame: Frame = {
		body,
		view: yaw ? 'side' : (cur.view ?? 'side'),
		face: blink ? 'sleep' : (cur.face ?? 'calm'),
		lookBack: !yaw && (cur.lookBack ?? false),
		air,
		yaw,
		arc,
		ears,
		fx: cur.fx ?? null,
		toy: cur.toy ?? null
	};
	if (done) {
		s.queue.shift();
		s.stepTime = 0;
	}
	return frame;
}
