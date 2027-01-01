import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render } from 'svelte/server';
import Scene from '#lib/scene/Scene.svelte';
import { sceneFor } from '#lib/scene/select.ts';
import { getSnapshot } from '#lib/server/collector.ts';
import { config } from '#lib/server/config.ts';
import { cachedCard } from '#lib/server/push/card-cache.ts';
import regular from '#lib/server/push/fonts/Poppins-Regular.ttf?inline';
import semibold from '#lib/server/push/fonts/Poppins-SemiBold.ttf?inline';
import fallback from '#lib/server/push/og-fallback.png?inline';
import { rasterize } from '#lib/server/push/raster.ts';
import type { SceneState, Snapshot } from '#lib/types.ts';
import { cardSvg } from './card';

const decode = (dataUrl: string) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');

let fonts: string[] | null = null;
// resvg only loads fonts from disk, so unpack the bundled ones once
function fontFiles(): string[] {
	if (fonts) return fonts;
	const dir = mkdtempSync(join(tmpdir(), 'wx-fonts-'));
	return (fonts = [regular, semibold].map((data, i) => {
		const file = join(dir, `${i}.ttf`);
		writeFileSync(file, decode(data));
		return file;
	}));
}

const PLACEHOLDER: SceneState = {
	dayPart: 'day',
	condition: 'partly-cloudy',
	windSpeed: 0,
	windDir: 0,
	moonPhase: 0.5,
	setting: 'lawn',
	pose: 'grass-flop',
	outfit: 'none',
	mood: 'nice'
};

async function draw() {
	let snapshot: Snapshot | null = null;
	try {
		snapshot = getSnapshot();
	} catch (error) {
		console.warn('[og] no snapshot:', (error as Error).message);
	}
	const scene = snapshot ? sceneFor(snapshot) : PLACEHOLDER;
	const sceneSvg = render(Scene, { props: { scene, framed: true } }).body;
	const png = await rasterize(cardSvg(snapshot, sceneSvg, scene.dayPart, config.timeZone, scene.condition), {
		font: { fontFiles: fontFiles(), loadSystemFonts: false, defaultFontFamily: 'Poppins' }
	});
	return { png, complete: snapshot?.current != null };
}

const card = cachedCard(draw, new Uint8Array(decode(fallback)));

export const GET = async () => {
	const { png, fallback: failed } = await card();
	return new Response(png, {
		headers: { 'content-type': 'image/png', 'cache-control': `public, max-age=${failed ? 30 : 300}` }
	});
};
