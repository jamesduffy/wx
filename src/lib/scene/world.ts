/* Where things are on the ground, shared by the scenery and Poppy's behaviour. */
import type { Pose } from '../types';

export const VIEW = { x: -20, y: 60, width: 440, height: 440 };
export const FAR_Y = 368;
export const NEAR_Y = 474;

export const SPOTS = {
	chair: { x: 296, y: 452 },
	bed: { x: 126, y: 458 },
	pool: { x: 312, y: 456 },
	shade: { x: 76, y: 398 },
	puddles: [
		{ x: 104, y: 462 },
		{ x: 300, y: 446 }
	],
	window: { x: 258 }
} as const;

/** Smaller the further back she is. */
export const depthScale = (y: number) => 0.47 + 0.17 * Math.min(1, Math.max(0, (y - FAR_Y) / (NEAR_Y - FAR_Y)));

/** Where the still frame puts her. */
export const STILL: Record<Pose, { x: number; y: number; lift: number; facing: 1 | -1 }> = {
	'grass-flop': { x: 186, y: 458, lift: 0, facing: 1 },
	trail: { x: 196, y: 458, lift: 0, facing: 1 },
	'tiny-chair': { x: SPOTS.chair.x - 6, y: SPOTS.chair.y, lift: 18, facing: -1 },
	asleep: { x: SPOTS.bed.x, y: SPOTS.bed.y, lift: 6, facing: 1 }
};
