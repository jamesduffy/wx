<!--
  Poppy and the weather right now, filling the screen with nothing to tap: for a smart display or a
  dashboard card. The site's header, footer and navigation are left off (see +layout.svelte).
-->
<script lang="ts">
	import Scene from '#lib/scene/Scene.svelte';
	import { sceneFor } from '#lib/scene/select.ts';
	import { useLive } from '#lib/ui/app-context.ts';
	import { conditionNow } from '#lib/ui/condition.ts';
	import { ago, compass, conditionLabel, deg, isCalm, withUnit } from '#lib/ui/format.ts';
	import { useSettings } from '#lib/ui/settings.svelte.ts';

	const live = useLive();
	const settings = useSettings();

	const u = $derived(settings.units);
	const snap = $derived(live.snapshot);
	const c = $derived(snap?.current ?? null);
	const today = $derived(snap?.forecast?.daily[0]);
	const credit = $derived(snap?.forecast ? (snap.forecast.attribution ?? 'Forecast by Tempest / WeatherFlow') : '');
	const minute = $derived(Math.floor(live.now / 60_000) * 60_000);
	const at = $derived(snap ? Math.max(minute, snap.generatedAt) : minute);
	const scene = $derived(snap ? sceneFor(snap, at) : null);
	const code = $derived(snap ? conditionNow(snap, at) : null);
	const condition = $derived(code ? conditionLabel[code] : '');
	const wind = $derived(live.wind);
	const stale = $derived(c !== null && live.now - c.time > 10 * 60_000);
</script>

<svelte:head>
	<title>Duffy WX</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class={['embed', (stale || live.offline) && 'stale']}>
	{#if scene}
		<div class="scene"><Scene {scene} moment={live.moment} paused={stale} /></div>
	{/if}
	<div class="readout">
		<h1 class="sr-only">Weather right now</h1>
		{#if c}
			<p class="temp">{deg(c.airTemp, u)}</p>
			<p class="cond">{condition}{condition && c.feelsLike !== null ? ' · ' : ''}{c.feelsLike !== null ? `Feels like ${deg(c.feelsLike, u)}` : ''}</p>
			<p>
				{#if today}High {deg(today.high, u)} · Low {deg(today.low, u)}{/if}
				{#if wind}
					{today ? '·' : ''} {isCalm(wind.speed, u) ? 'Calm' : `Wind ${compass(wind.dir)} ${withUnit(wind.speed, 'speed', u)}`}
				{/if}
			</p>
			{#if stale || live.offline}
				<p class="warn">{live.offline ? 'Offline' : 'Station quiet'} · last reading {ago(c.time, live.now)}</p>
			{/if}
		{:else}
			<p class="cond">Waiting for the station…</p>
		{/if}
	</div>
	{#if snap?.mock}<p class="note sample">Sample data</p>{/if}
	{#if credit}<p class="note credit">{credit}</p>{/if}
</div>

<style>
	.embed { position: fixed; inset: 0; overflow: hidden; background: #25476f; color: #fff; text-shadow: 0 1px 3px rgb(0 0 0 / 0.6); }
	.scene { position: absolute; inset: 0; }
	.scene :global(svg:first-child) { width: 100%; height: 100%; display: block; }
	/* Large type, sized to the screen, to be read from across a room. */
	.readout { position: absolute; inset: 0; padding: 4vmin 5vmin; font-size: clamp(0.9rem, 4.5vmin, 2.4rem); background: radial-gradient(110vmin 75vmin at 0 0, rgb(5 12 28 / 0.68), rgb(5 12 28 / 0.4) 50%, transparent); }
	.readout p { margin: 0; }
	.temp { font-size: 24vmin; font-weight: 250; line-height: 1; letter-spacing: -0.03em; }
	.cond { font-size: 1.25em; font-weight: 600; }
	.warn { color: #ffd666; font-weight: 600; }
	.stale .temp { opacity: 0.6; }
	.stale .scene { filter: saturate(0.35) brightness(0.85); }
	.note { position: absolute; margin: 0; font-size: clamp(0.6rem, 2vmin, 0.9rem); }
	.credit { right: 2vmin; bottom: 1vmin; max-width: 70vw; text-align: right; opacity: 0.8; }
	.sample { right: 2vmin; top: 2vmin; padding: 2px 8px; border-radius: 8px; background: #ffd666; color: #2b1d00; text-shadow: none; }
</style>
