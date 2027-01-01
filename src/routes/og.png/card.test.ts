import { describe, expect, it } from 'vitest';
import type { Snapshot } from '#lib/types.ts';
import { cardSvg } from './card';

describe('share card', () => {
	it("names the scene's condition when there is no forecast", () => {
		const snapshot = { current: { time: 0, airTemp: 10, feelsLike: 9 }, forecast: null, mock: false };
		const svg = cardSvg(
			snapshot as unknown as Snapshot,
			'<svg></svg>',
			'day',
			'UTC',
			'drizzle'
		);
		expect(svg).toContain('>Drizzle</text>');
		expect(svg).not.toContain('Right now');
	});
});
