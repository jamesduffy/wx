// The share card rasterizes the scene with resvg, whose native code aborts the whole
// process on some geometry. So every scene that can happen is drawn here, in a child.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { cardSvg } from '../../routes/og.png/card';
import type { Condition, SceneState, Snapshot } from '../types';
import Scene from './Scene.svelte';
import { sceneFor } from './select';

const NOW = 1_750_000_000_000;
const CONDITIONS: Condition[] = ['clear', 'partly-cloudy', 'cloudy', 'fog', 'drizzle', 'rain', 'storm', 'snow', 'haze'];

/** Run the selector over the whole range of weather and keep each distinct picture. */
function reachable(): SceneState[] {
	const scenes = new Map<string, SceneState>();
	const sun = [[-20, 1], [-3, 1], [-3, -1], [5, 1], [40, 1]];
	for (const [altitude, noon] of sun)
		for (const condition of CONDITIONS)
			for (const feelsLike of [2, 13, 19, 31])
				for (const windAvg of [0, 9])
					for (const [rainRate, aqi, alert] of [[0, 20, false], [0.2, 20, false], [6, 20, false], [0, 180, false], [0, 20, true]] as const) {
						const snapshot = {
							generatedAt: NOW,
							current: {
								airTemp: feelsLike, feelsLike, humidity: 50, windAvg, windGust: windAvg, windDir: windAvg > 0 ? 90 : 270,
								rainRate, lastStrikeTime: null, lastStrikeDistance: null
							},
							forecast: { condition, hourly: [], daily: [] },
							air: { aqi },
							alerts: alert ? [{ severity: 'Severe', expires: NOW + 1 }] : [],
							sunMoon: { sunAltitude: altitude, solarNoon: NOW + noon, moonPhase: 0.3 }
						} as unknown as Snapshot;
						const scene = sceneFor(snapshot);
						scenes.set(JSON.stringify({ ...scene, windSpeed: Math.min(scene.windSpeed, 18) }), scene);
					}
	const all = [...scenes.values()];
	// the moon's outline degenerates at new, quarter and full
	const night = all.find((s) => s.dayPart === 'night' && s.condition === 'clear')!;
	for (const moonPhase of [0, 0.25, 0.5, 0.75, 1]) all.push({ ...night, moonPhase });
	return all;
}

const CHILD = `
const { Resvg } = require(process.argv[1]);
const svgs = JSON.parse(require('fs').readFileSync(0));
svgs.forEach(([name, svg]) => {
	process.stdout.write(name + '\\n');
	new Resvg(svg).render();
});
process.stdout.write('done\\n');`;

function draw(resvg: string, svgs: string[][]) {
	return new Promise<{ status: number | string | null; last: string | undefined }>((resolve) => {
		const child = spawn(process.execPath, ['-e', CHILD, resvg], { stdio: ['pipe', 'pipe', 'ignore'] });
		let out = '';
		child.stdout.on('data', (chunk) => (out += chunk));
		child.stdin.on('error', () => {});
		child.on('close', (code, signal) => resolve({ status: signal ?? code, last: out.trim().split('\n').at(-1) }));
		child.stdin.end(JSON.stringify(svgs));
	});
}

describe('rasterizing the scene', () => {
	it('draws every reachable scene, on the share card and alone', { timeout: 300_000 }, async () => {
		const scenes = reachable();
		expect(scenes.length).toBeGreaterThan(100);
		expect(new Set(scenes.map((s) => s.mood)).size).toBe(13);
		const svgs = scenes.flatMap((scene) => {
			const name = Object.values(scene).join(' ');
			const body = render(Scene, { props: { scene, framed: true } }).body;
			return [
				[`card: ${name}`, cardSvg(null, body, scene.dayPart, 'UTC')],
				[`alone: ${name}`, body.replace('width="100%" height="100%"', 'width="400" height="500"')],
				[`square: ${name}`, body.replace('width="100%" height="100%"', 'width="440" height="440"')]
			];
		});
		const resvg = createRequire(import.meta.url).resolve('@resvg/resvg-js');
		const lanes = Math.max(1, availableParallelism() - 1);
		const results = await Promise.all(
			Array.from({ length: lanes }, (_, lane) =>
				draw(resvg, svgs.filter((_, i) => i % lanes === lane))
			)
		);
		// if a child died, the last line it printed names the culprit
		expect(results.filter((r) => r.status !== 0 || r.last !== 'done')).toEqual([]);
	});
});
