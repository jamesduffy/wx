import { describe, expect, it } from 'vitest';
import { POSES, gaitBody, solve } from './rig';
import { turnBody, turned, yawAt } from './turn';

const paint = { from: -26, far: '#d9cddc', coat: '#fffaf3' };

describe('turning round', () => {
	it('is led by the head and followed by the tail', () => {
		const yaw = yawAt(0.4);
		expect(yaw.head).toBeGreaterThan(yaw.body);
		expect(yaw.body).toBeGreaterThan(yaw.tail);
		expect(yawAt(1)).toEqual({ head: Math.PI, body: Math.PI, tail: Math.PI });
	});

	it('never flattens her, in any gait', () => {
		for (const from of [POSES.stand, gaitBody('walk', 0.3), gaitBody('run', 0.7)])
			for (let u = 0; u <= 1; u += 0.02) {
				const body = turnBody(from, u);
				const shape = turned(solve(body), body, yawAt(u), paint);
				expect(Number(shape.parts.tube.width)).toBeGreaterThanOrEqual(62);
				for (const { transform } of Object.values(shape.parts))
					expect(String(transform ?? '')).not.toMatch(/NaN|scale\(-?0(\.0+)?[ )]/);
			}
	});

	it('ends on the mirror image of standing, so nothing jumps when she sets off', () => {
		const end = turnBody(gaitBody('trot', 0.2), 1);
		const paws = end.feet.map(([x]) => x);
		const stand = POSES.stand.feet.map(([x]) => x);
		expect(paws).toEqual([stand[2], stand[3], stand[0], stand[1]].map((x) => expect.closeTo(x, 5)));
	});

	it('leaves the side view as it was when not turning', () => {
		const shape = turned(solve(POSES.stand), POSES.stand, yawAt(0), paint);
		expect(Number(shape.parts.tube.x)).toBe(-76);
		expect(Number(shape.parts.tube.width)).toBe(138);
		expect(shape.order).toEqual(['leg0', 'leg1', 'tail', 'body', 'neck', 'leg2', 'haunch', 'leg3', 'head']);
	});
});
