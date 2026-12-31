<script lang="ts">
	import { useLive } from '#lib/ui/app-context.ts';
	import { ago, fmtDate, num } from '#lib/ui/format.ts';
	import { useSettings } from '#lib/ui/settings.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const live = useLive();
	const settings = useSettings();
	const s = $derived(data.station);
	const last = $derived(live.snapshot?.current?.time ?? s?.lastObservation ?? null);
</script>

<svelte:head><title>Station · Duffy WX</title></svelte:head>

<div class="page">
	<h1>The station</h1>

	<section class="card">
		<h2>Health</h2>
		{#if s}
			<dl class="facts">
				<div><dt>Status</dt><dd>{s.online ? 'Online' : 'Offline'}</dd></div>
				<div><dt>Last observation</dt><dd>{last ? ago(last, live.now) : '—'}</dd></div>
				<div><dt>Battery</dt><dd>{s.batteryVolts === null ? '—' : `${num(s.batteryVolts, 2)} V`}</dd></div>
				<div><dt>Signal</dt><dd>{s.signalRssi === null ? '—' : `${num(s.signalRssi)} dBm`}</dd></div>
				<div><dt>Firmware</dt><dd>{s.firmware ?? '—'}</dd></div>
				<div><dt>Recording since</dt><dd>{s.since ? fmtDate(s.since, settings.timeZone) : '—'}</dd></div>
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
			<li>The station reports to its hub, which uploads to the Tempest cloud.</li>
			<li>Our server keeps one live connection to Tempest, and periodically fetches the forecast, air quality and National Weather Service alerts.</li>
			<li>Readings are stored for history and records, then pushed to your browser as they arrive. Visiting the site never contacts those services for weather data.</li>
		</ol>
		<p>The map shows a deliberately offset circle, not where the station really is.</p>
	</section>
</div>
