<script lang="ts">
	import { onMount } from 'svelte';
	import type { Map as MapLibreMap } from 'maplibre-gl';
	import type { PublicLocation } from '../types';

	let { dark }: { dark: boolean } = $props();

	// Iowa Environmental Mesonet NEXRAD composite: current plus past frames.
	// mesonet.agron.iastate.edu/cache redirects here without CORS headers, so call it directly.
	const FRAMES = [50, 40, 30, 20, 10, 0];
	const tiles = (m: number) =>
		`https://iem.weather.im/cache/tile.py/1.0.0/nexrad-n0q-900913${m ? `-m${String(m).padStart(2, '0')}m` : ''}/{z}/{x}/{y}.png`;
	const MAX_ZOOM = 11; // Keeps the approximate location coarse.

	let container: HTMLDivElement;
	let map: MapLibreMap | null = null;
	let frame = $state(FRAMES.length - 1);
	let playing = $state(false);
	let ready = $state(false);
	let message = $state('Loading radar map…');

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

	onMount(() => {
		let cancelled = false;
		async function init() {
			try {
				const res = await fetch('/api/location');
				if (res.status === 503) {
					message = 'The map location is not available yet.';
					return;
				}
				if (!res.ok) throw new Error('location');
				const location: PublicLocation | null = await res.json();
				if (!location || !Number.isFinite(location.lat)) {
					message = 'The map location is not available yet.';
					return;
				}
				const [maplibre, worker] = await Promise.all([
					import('maplibre-gl'),
					import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
					import('maplibre-gl/dist/maplibre-gl.css')
				]);
				if (cancelled) return;
				maplibre.setWorkerUrl(worker.default);
				const m = new maplibre.Map({
					container,
					style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`,
					center: [location.lon, location.lat],
					zoom: 9,
					minZoom: 4,
					maxZoom: MAX_ZOOM,
					cooperativeGestures: true,
					attributionControl: { compact: true }
				});
				map = m;
				m.addControl(new maplibre.NavigationControl({ showCompass: false }));
				m.on('load', () => {
					for (const minutes of FRAMES) {
						m.addSource(`radar-${minutes}`, {
							type: 'raster',
							tiles: [tiles(minutes)],
							tileSize: 256,
							maxzoom: 10,
							attribution: 'Radar: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a> / NOAA NEXRAD'
						});
						m.addLayer({ id: `radar-${minutes}`, type: 'raster', source: `radar-${minutes}`, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0 } });
					}
					m.addSource('station', {
						type: 'geojson',
						data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle(location)] } }
					});
					m.addLayer({ id: 'station-fill', type: 'fill', source: 'station', paint: { 'fill-color': '#f97316', 'fill-opacity': 0.25 } });
					m.addLayer({ id: 'station-line', type: 'line', source: 'station', paint: { 'line-color': '#f97316', 'line-width': 2 } });
					ready = true;
					message = '';
				});
			} catch {
				message = "The radar map couldn't load.";
			}
		}
		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry.isIntersecting) return;
				observer.disconnect();
				void init();
			},
			{ rootMargin: '200px' }
		);
		observer.observe(container);
		return () => {
			cancelled = true;
			observer.disconnect();
			map?.remove();
		};
	});
</script>

<div class="map">
	<div class="canvas" bind:this={container}></div>
	{#if message}<p>{message}</p>{/if}
</div>
<div class="controls">
	<button type="button" onclick={() => (playing = !playing)} disabled={!ready}>{playing ? 'Pause' : 'Play'}</button>
	<input type="range" min="0" max={FRAMES.length - 1} bind:value={frame} oninput={() => (playing = false)} disabled={!ready} aria-label="Radar time" />
	<span>{FRAMES[frame] ? `${FRAMES[frame]} min ago` : 'Latest'}</span>
</div>
<p class="muted note">The orange circle is an approximate location, deliberately offset. It is not the station's exact position.</p>

<style>
	.map { position: relative; height: 320px; border-radius: 14px; overflow: hidden; background: var(--track); }
	.canvas { width: 100%; height: 100%; }
	.map p { position: absolute; inset: 0; display: grid; place-content: center; margin: 0; color: var(--muted); pointer-events: none; }
	.map :global(.maplibregl-ctrl-attrib), .map :global(.maplibregl-ctrl-group) { color: #111; }
	.controls { display: flex; align-items: center; gap: 12px; margin-top: 10px; font-size: 0.85rem; }
	input { flex: 1; min-width: 0; accent-color: var(--accent); }
	.controls span { min-width: 6.5em; text-align: right; }
	.note { font-size: 0.75rem; margin: 6px 0 0; }
</style>
