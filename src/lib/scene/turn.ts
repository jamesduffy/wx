/*
 * The turn-around. Instead of flipping the drawing, her skeleton is rotated about the
 * vertical axis and projected: she comes round facing us, the head first and the tail last.
 * Every width is made of round volumes, so nothing ever flattens.
 *
 * Yaw runs from 0 (the way she was facing) to PI (the other way), through facing the camera.
 */
import { mix } from './palette';
import type { Body, Feet, solve } from './rig';
import { BONE, PAW_Y, POSES, mixBody } from './rig';

export interface Yaw {
	body: number;
	head: number;
	tail: number;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (u: number) => u * u * (3 - 2 * u);

/** The head leads and the tail trails. */
export const yawAt = (u: number): Yaw => ({
	head: Math.PI * smooth(clamp(u / 0.72)),
	body: Math.PI * smooth(clamp((u - 0.08) / 0.84)),
	tail: Math.PI * smooth(clamp((u - 0.22) / 0.78))
});

/** far hind, far front, near hind, near front: when each paw starts its step */
const STEPS = [0.45, 0.15, 0.3, 0];
const STEP = 0.5;

/**
 * Her body part-way round: little steps, one paw after another, each ending where its
 * opposite number stood, so the mirrored side view takes over without a jump.
 */
export function turnBody(from: Body, u: number): Body {
	const base = mixBody(from, POSES.stand, smooth(clamp(u / 0.25)));
	return {
		...base,
		headY: base.headY - 3 * Math.sin(Math.PI * u),
		feet: base.feet.map(([x, y], i) => {
			const p = clamp((u - STEPS[i]) / STEP);
			const to = POSES.stand.feet[(i + 2) % 4][0];
			return [x + (to - x) * smooth(p), y + (PAW_Y - y) * smooth(p) - 13 * Math.sin(Math.PI * p)];
		}) as Feet
	};
}

/** Sideways position of each leg: half the width of her shoulders and hips. */
const WIDTH = [-24, -17, 24, 17];
/** painting order between her two sides */
const LAYER = [-18, -17, 17, 19];

const f = (n: number) => n.toFixed(2);

export type Attrs = Record<string, string | number>;

export interface Turned {
	/** attributes for each data-part */
	parts: Record<string, Attrs>;
	/** data-parts from furthest to nearest */
	order: string[];
	/** colour of each leg, and how strongly it is outlined */
	legs: { fill: string; edge: number }[];
	paw: { rect: Attrs; toes: Attrs };
}

export function turned(
	pose: ReturnType<typeof solve>,
	body: Body,
	yaw: Yaw,
	{ from, far, coat }: { from: number; far: string; coat: string }
): Turned {
	const c = Math.cos(yaw.body);
	const s = Math.sin(yaw.body);
	const side = c < 0 ? -1 : 1;
	const parts: Record<string, Attrs> = {};
	const depth: Record<string, number> = { tail: -1 - 200 * s, body: 0, neck: 0.1, head: 1000 };

	const legs = pose.points.map((l, i) => {
		// nearer the camera is lower on the ground
		const put = ([x, y]: [number, number]): [number, number] => [x * c - WIDTH[i] * s, y + 0.12 * x * s];
		const hip = put(l.hip);
		const knee = put(l.knee);
		const foot = put(l.foot);
		const bone = (a: [number, number], b: [number, number]) => {
			const dx = b[0] - a[0];
			const dy = b[1] - a[1];
			return `translate(${f(a[0])} ${f(a[1])}) rotate(${f((Math.atan2(dy, dx) * 180) / Math.PI)}) scale(${f(Math.max(0.6, Math.hypot(dx, dy) / BONE))} 1)`;
		};
		parts[`upper${i}`] = { transform: bone(hip, knee) };
		parts[`lower${i}`] = { transform: bone(knee, foot) };
		parts[`paw${i}`] = { transform: `translate(${f(foot[0])} ${f(foot[1])}) scale(${side} 1)` };
		depth[`leg${i}`] = l.hip[0] * s + LAYER[i] * c;
		const bright = clamp(0.5 + (LAYER[i] > 0 ? 0.5 : -0.5) * c + (l.hip[0] * s) / 50);
		return { fill: mix(far, coat, bright), edge: bright };
	});
	depth.haunch = Math.max(depth.leg0, depth.leg2) + 0.5;

	const pitch = `translate(0 ${f(body.y)}) rotate(${f(body.pitch * c)} ${f(body.pivot * c)} -70)`;
	parts.body = { transform: pitch };
	parts.haunch = { transform: pitch };
	parts['haunch-in'] = { transform: `translate(${f(-50 * c)} 0) scale(${side} 1) translate(50 0)`, opacity: f(clamp(Math.abs(c) * 3 - 0.9)) };

	// Her trunk: a ball at each end and a tube between them.
	parts.tube = { x: f(Math.min(-45 * c, 31 * c) - 31), width: f(76 * Math.abs(c) + 62) };
	parts.chest = { cx: f(38 * c) };
	parts.hip = { cx: f(-50 * c) };
	parts['spot-back'] = { cx: f(-4 * c), rx: f(19 * (0.65 + 0.35 * Math.abs(c))) };
	parts['spot-hip'] = { cx: f(-60 * c), opacity: f(clamp(Math.abs(c) * 3 - 0.9)) };
	parts.freckles = { transform: `translate(${f(24 - 24 * c)} 0)` };
	// seen from the front, her chest is nearest to us
	parts.bib = { cx: f(38 * c), opacity: f(clamp(s * 3 - 0.8)), display: s > 0.27 ? 'inline' : 'none' };

	const left = Math.min(from * c, 96 * c) - 40 * s;
	const cloth = { x: f(left), width: f((96 - from) * Math.abs(c) + 80 * s) };
	parts.cloth = cloth;
	parts['cloth-hem'] = cloth;
	parts['cloth-band'] = cloth;
	parts['cloth-stripes'] = { d: `M${f((from + 28) * c)} -130V-20M${f((from + 54) * c)} -130V-20`, opacity: f(1 - s) };
	parts['cloth-edge'] = { x: f(from * c - (c < 0 ? 11 : 0)), opacity: f(1 - s) };
	parts['cloth-flap'] = { x: f(-6 * c - 12), opacity: f(Math.abs(c)) };
	parts['cloth-buttons'] = { transform: `translate(${f(26 * c - 26)} 0)` };

	// The tail swings round behind everything, peeking out to one side on the way.
	const tc = Math.cos(yaw.tail);
	const ts = Math.sin(yaw.tail);
	const bend = (x: number, sway: number) => f(x * tc + sway * ts);
	const d = `M0 0C${bend(-20, 14)} -2 ${bend(-34, 34)} -16 ${bend(-36, 46)} -42`;
	parts.tail0 = { d };
	parts.tail1 = { d };
	parts.tail = { transform: `translate(${f(-70 * c)} ${f(pose.tailAt[1])}) rotate(${f(body.tail * tc)})` };

	const hc = Math.cos(yaw.head);
	const [hx, hy] = pose.headAt;
	const neck: [number, number] = [pose.neckAt[0] * c, pose.neckAt[1]];
	const nx = (hx - 6) * hc - neck[0];
	const ny = hy + 14 - neck[1];
	parts.neck = {
		transform: `translate(${f(neck[0])} ${f(neck[1])}) rotate(${f((Math.atan2(ny, nx) * 180) / Math.PI)}) scale(${f(Math.max(0.3, Math.hypot(nx, ny) / 50))} 1)`
	};

	const order = Object.keys(depth).sort((a, b) => depth[a] - depth[b]);
	return {
		parts,
		order,
		legs,
		paw: {
			rect: { x: f(-10 - s), width: f(26 - 4 * s) },
			toes: { transform: `translate(${f(-4.5 * s)} 0)` }
		}
	};
}

/** Which head drawing to use part-way round, and where it goes. */
export function turnedHead(pose: ReturnType<typeof solve>, body: Body, yaw: Yaw, facing: 1 | -1) {
	const c = Math.cos(yaw.head);
	const [hx, hy] = pose.headAt;
	const view: 'side' | 'front' = Math.abs(c) > 0.7 ? 'side' : 'front';
	return view === 'side'
		? {
				view,
				x: hx * c,
				transform: `translate(${f(hx * c)} ${f(hy)}) rotate(${f(body.headTilt * c)}) scale(${c > 0 ? -0.66 : 0.66} 0.66)`,
				face: 0
			}
		: {
				view,
				x: hx * c,
				// cancels the mirroring of the whole dog, so her folded ear stays put as she comes round
				transform: `translate(${f((hx - 8) * c)} ${f(hy)}) scale(${facing * 0.66} 0.66)`,
				/** the face slides across the head towards where she is looking */
				face: c * facing * 24
			};
}
