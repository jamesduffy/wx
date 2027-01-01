<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { Map as MapLibreMap } from 'maplibre-gl';
	import type { PublicLocation } from '../types';
	import { useLive } from './app-context';

	let { dark }: { dark: boolean } = $props();
	const live = useLive();

	// Iowa Environmental Mesonet NEXRAD composite: current plus past frames.
	// mesonet.agron.iastate.edu/cache redirects here without CORS headers, so call it directly.
	const FRAMES = [50, 40, 30, 20, 10, 0];
	const tiles = (m: number) =>
		`https://iem.weather.im/cache/tile.py/1.0.0/nexrad-n0q-900913${m ? `-m${String(m).padStart(2, '0')}m` : ''}/{z}/{x}/{y}.png`;
	const MAX_ZOOM = 11; // Keeps the approximate location coarse.

	const REFRESH_MS = 5 * 60_000;
	const TIMEOUT_MS = 15_000;

	let container: HTMLDivElement;
	let map: MapLibreMap | null = null;
	let location: PublicLocation | null = null;
	let styled = '';
	let frame = $state(FRAMES.length - 1);
	let playing = $state(false);
	let ready = $state(false);
	let message = $state('Loading radar map…');
	let radarFailed = $state(false);
	let failed = $state(false);

	const styleUrl = (d: boolean) => `https://tiles.openfreemap.org/styles/${d ? 'dark' : 'positron'}`;
	// The stamp changes every five minutes so the browser asks for new imagery.
	const stamped = (minutes: number) => `${tiles(minutes)}?t=${Math.floor(Date.now() / REFRESH_MS)}`;
	let start = () => {};

	function circle({ lat, lon, radiusM }: PublicLocation): [number, number][] {
		const dLat = radiusM / 111_320;
		const dLon = dLat / Math.cos((lat * Math.PI) / 180);
		return Array.from({ length: 65 }, (_, i) => {
			const a = (i / 64) * 2 * Math.PI;
			return [lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)];
		});
	}

	$effect(() => {
		if (!ready) return;
		FRAMES.forEach((m, i) => map?.setPaintProperty(`radar-${m}`, 'raster-opacity', i === frame ? 0.6 : 0));
	});

	$effect(() => {
		if (!playing) return;
		const id = setInterval(() => (frame = (frame + 1) % FRAMES.length), 700);
		return () => clearInterval(id);
	});

	// The basemap follows the site's light or dark theme.
	$effect(() => {
		const url = styleUrl(dark);
		untrack(() => {
			if (!map || url === styled) return;
			ready = false;
			styled = url;
			map.setStyle(url, { diff: false });
		});
	});

	function refresh() {
		if (!map || !ready) return;
		radarFailed = false;
		for (const minutes of FRAMES) {
			(map.getSource(`radar-${minutes}`) as { setTiles?: (t: string[]) => void } | undefined)?.setTiles?.([stamped(minutes)]);
		}
	}
	$effect(() => {
		if (live.epoch) untrack(refresh);
	});

	function addOverlays() {
		const m = map!;
		if (m.getSource('station')) return;
		for (const minutes of FRAMES) {
			m.addSource(`radar-${minutes}`, {
				type: 'raster',
				tiles: [stamped(minutes)],
				tileSize: 256,
				maxzoom: 10,
				attribution: 'Radar: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a> / NOAA NEXRAD'
			});
			m.addLayer({ id: `radar-${minutes}`, type: 'raster', source: `radar-${minutes}`, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0 } });
		}
		const { lat, lon } = location!;
		m.addSource('station', {
			type: 'geojson',
			data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle(location!)] } }
		});
		m.addLayer({ id: 'station-fill', type: 'fill', source: 'station', paint: { 'fill-color': '#f97316', 'fill-opacity': 0.25 } });
		m.addLayer({ id: 'station-line', type: 'line', source: 'station', paint: { 'line-color': '#f97316', 'line-width': 2 } });
		// The true-size circle is a speck when zoomed out, so ring the area as well. A ring, not a dot:
		// this is a neighbourhood, not a point.
		m.addSource('area', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lon, lat] } } });
		m.addLayer({ id: 'area-halo', type: 'circle', source: 'area', paint: { 'circle-radius': 16, 'circle-opacity': 0, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 7 } });
		m.addLayer({ id: 'area-ring', type: 'circle', source: 'area', paint: { 'circle-radius': 18, 'circle-opacity': 0, 'circle-stroke-color': '#c2410c', 'circle-stroke-width': 3 } });
		ready = true;
		message = '';
	}

	/** MapLibre opens the credit on load; on a phone it would cover much of the map. */
	function collapseCredit() {
		if (container.clientWidth >= 600) return;
		const credit = container.querySelector('.maplibregl-ctrl-attrib');
		credit?.classList.remove('maplibregl-compact-show');
		credit?.removeAttribute('open');
	}

	function retry() {
		map?.remove();
		map = null;
		ready = false;
		failed = false;
		radarFailed = false;
		message = 'Loading radar map…';
		start();
	}

	onMount(() => {
		let cancelled = false;
		let timeout: ReturnType<typeof setTimeout> | undefined;

		function fail(text: string) {
			clearTimeout(timeout);
			message = text;
			failed = true;
		}

		async function init() {
			try {
				const res = await fetch('/api/location', { signal: AbortSignal.timeout(TIMEOUT_MS) });
				if (res.status === 503) return fail('The map location is not available yet.');
				if (!res.ok) throw new Error('location');
				location = await res.json();
				if (!location || !Number.isFinite(location.lat)) return fail('The map location is not available yet.');
				const [maplibre, worker] = await Promise.all([
					import('maplibre-gl'),
					import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
					import('maplibre-gl/dist/maplibre-gl.css')
				]);
				if (cancelled) return;
				maplibre.setWorkerUrl(worker.default);
				styled = styleUrl(dark);
				const m = new maplibre.Map({
					container,
					style: styled,
					center: [location.lon, location.lat],
					zoom: 9,
					minZoom: 4,
					maxZoom: MAX_ZOOM,
					cooperativeGestures: true,
					attributionControl: { compact: true }
				});
				map = m;
				m.addControl(new maplibre.NavigationControl({ showCompass: false }));
				clearTimeout(timeout);
				timeout = setTimeout(() => !ready && fail('The map is taking too long to load.'), TIMEOUT_MS);
				m.on('style.load', () => {
					clearTimeout(timeout);
					failed = false;
					addOverlays();
					m.once('idle', collapseCredit);
				});
				m.on('error', (e) => {
					const source = (e as { sourceId?: string }).sourceId;
					if (source?.startsWith('radar-')) radarFailed = true;
					else if (!ready) fail("The map couldn't load.");
				});
				m.on('data', (e) => {
					const event = e as { sourceId?: string; tile?: unknown };
					if (event.tile && event.sourceId?.startsWith('radar-')) radarFailed = false;
				});
			} catch {
				fail("The radar map couldn't load.");
			}
		}

		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry.isIntersecting) return;
				observer.disconnect();
				start = () => void init();
				start();
			},
			{ rootMargin: '200px' }
		);
		observer.observe(container);
		const timer = setInterval(refresh, REFRESH_MS);
		return () => {
			cancelled = true;
			clearTimeout(timeout);
			clearInterval(timer);
			observer.disconnect();
			map?.remove();
		};
	});
</script>

<div class="map">
	<div class="canvas" bind:this={container}></div>
	{#if message}
		<div class="state" role="status">
			<p>{message}</p>
			{#if failed}<button type="button" onclick={retry}>Try again</button>{/if}
		</div>
	{:else if radarFailed}
		<p class="warning" role="status">Radar imagery isn't loading right now.</p>
	{/if}
</div>
<div class="controls">
	<button type="button" onclick={() => (playing = !playing)} disabled={!ready}>{playing ? 'Pause' : 'Play'}</button>
	<input type="range" min="0" max={FRAMES.length - 1} bind:value={frame} oninput={() => (playing = false)} disabled={!ready} aria-label="Radar time" />
	<span>{FRAMES[frame] ? `${FRAMES[frame]} min ago` : 'Latest'}</span>
</div>
<p class="muted note">The orange circle is an approximate location, deliberately offset. It is not the station's exact position.</p>

<style>
	.map { position: relative; flex: 1 0 320px; border-radius: 14px; overflow: hidden; background: var(--track); }
	.canvas { position: absolute; inset: 0; }
	.state { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 10px; padding: 16px; text-align: center; color: var(--muted); pointer-events: none; }
	.state p { margin: 0; }
	.state button { pointer-events: auto; min-height: 44px; }
	.warning { position: absolute; top: 10px; left: 10px; right: 64px; margin: 0; padding: 6px 10px; border-radius: 10px; background: #ffd666; color: #2b1d00; font-size: 0.8rem; font-weight: 600; }
	.map :global(.maplibregl-ctrl-group button) { width: 44px; height: 44px; }
	.map :global(.maplibregl-ctrl-attrib), .map :global(.maplibregl-ctrl-group) { color: #111; }
	.controls { display: flex; align-items: center; gap: 12px; margin-top: 10px; font-size: 0.85rem; }
	input { flex: 1; min-width: 0; height: 44px; accent-color: var(--accent); }
	.controls button { min-height: 44px; min-width: 64px; }
	.controls span { min-width: 6.5em; text-align: right; }
	.note { font-size: 0.75rem; margin: 6px 0 0; }
</style>
