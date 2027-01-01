<script lang="ts">
	import { untrack } from 'svelte';
	import { useLive } from '#lib/ui/app-context.ts';
	import { ago, fmtDate, num } from '#lib/ui/format.ts';
	import { useSettings } from '#lib/ui/settings.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const live = useLive();
	const settings = useSettings();
	let s = $state.raw(untrack(() => data.station));
	$effect(() => {
		if (!live.epoch) return; // Refetch on returning to the page.
		fetch('/api/station', { cache: 'no-cache' })
			.then((res) => (res.ok ? res.json() : null))
			.then((r) => (s = r ?? s))
			.catch(() => {});
	});
	const last = $derived(live.snapshot?.current?.time ?? s?.lastObservation ?? null);
</script>

<svelte:head><title>Station · Duffy WX</title></svelte:head>

<div class="page">
	<h1>The station</h1>

	<section class="card">
		<h2>Health</h2>
		{#if s}
			<dl class="facts">
				<div><dt>Status</dt><dd>{live.offline ? 'Unknown (you are offline)' : s.online ? 'Online' : 'Offline'}</dd></div>
				{#if last}<div><dt>Last observation</dt><dd>{ago(last, live.now)}</dd></div>{/if}
				{#if s.batteryVolts != null}<div><dt>Battery</dt><dd>{num(s.batteryVolts, 2)} V</dd></div>{/if}
				{#if s.signalRssi != null}<div><dt>Signal</dt><dd>{num(s.signalRssi)} dBm</dd></div>{/if}
				{#if s.firmware}<div><dt>Firmware</dt><dd>{s.firmware}</dd></div>{/if}
				{#if s.since}<div><dt>Recording since</dt><dd>{fmtDate(s.since, settings.timeZone)}</dd></div>{/if}
			</dl>
		{:else}
			<p class="muted">Station health is unavailable right now.</p>
		{/if}
	</section>

	<section class="card">
		<h2>Hardware</h2>
		<p>A WeatherFlow Tempest: a single solar-powered sensor head with no moving parts. It measures temperature, humidity, pressure, wind, rain, sunlight, UV and lightning, and talks by radio to a hub indoors.</p>
		<p>Air quality comes from a separate PurpleAir particle sensor.</p>
	</section>

	<section class="card">
		<h2>How this site works</h2>
		<ol>
			<li>The station sends its readings by radio to the hub indoors.</li>
			<li>Our server collects them as they arrive, and periodically fetches the forecast, air quality and National Weather Service alerts.</li>
			<li>Readings are stored for history and records, then sent on to your browser. Only the radar and map are loaded by your browser from their providers.</li>
		</ol>
		<p>The map shows a deliberately offset circle, not where the station really is.</p>
	</section>
</div>
