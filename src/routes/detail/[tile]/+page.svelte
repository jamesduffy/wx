<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { Metric, Range, Records } from '#lib/types.ts';
	import { useLive } from '#lib/ui/app-context.ts';
	import { aqiLabel, compass, deg, fmtDate, fmtDateTime, fmtTime, isCalm, metricFormat, metricInfo, moonName, num, uvLabel, withUnit } from '#lib/ui/format.ts';
	import HistoryChart from '#lib/ui/HistoryChart.svelte';
	import Moon from '#lib/ui/Moon.svelte';
	import RangePicker from '#lib/ui/RangePicker.svelte';
	import { useSettings } from '#lib/ui/settings.svelte.ts';
	import SunArc from '#lib/ui/SunArc.svelte';
	import { tiles } from '#lib/ui/tiles.ts';
	import { isDailyTotal, readRange } from '#lib/ui/query.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const live = useLive();
	const settings = useSettings();

	const range = $derived(readRange(page.url, '24h'));
	const setRange = (r: Range) =>
		goto(`?range=${r}`, { replace: true, reset: false });

	// "Back" returns to wherever in the app you came from; a direct visit goes home.
	let cameFromApp = false;
	afterNavigate(({ from, to }) => {
		if (from && from.url.pathname !== to?.url.pathname) cameFromApp = true;
	});
	function back(e: MouseEvent) {
		if (!cameFromApp || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		history.back();
	}

	let records = $state.raw<Records | null>(null);
	$effect(() => {
		live.epoch; // Refetch on returning to the page.
		fetch('/api/records', { cache: 'no-cache' })
			.then((res) => (res.ok ? res.json() : null))
			.then((r) => (records = r ?? records))
			.catch(() => {}); // Records are optional here.
	});

	const tile = $derived(tiles[data.tile]);
	const u = $derived(settings.units);
	const tz = $derived(settings.timeZone);
	const c = $derived(live.snapshot?.current ?? null);
	const air = $derived(live.snapshot?.air ?? null);
	const sun = $derived(live.snapshot?.sunMoon ?? null);
	const related = $derived(records?.allTime.filter((r) => (tile.metrics as Metric[]).includes(r.metric)) ?? []);

	const facts = $derived.by((): [string, string][] => {
		if (data.tile === 'air') {
			return air ? [['AQI', num(air.aqi)], ['Category', aqiLabel[air.category]], ['PM2.5 (corrected)', `${num(air.pm25, 1)} µg/m³`], ['Measured', fmtTime(air.time, tz)]] : [];
		}
		if (data.tile === 'sun') {
			return sun
				? [
						['Sunrise', fmtTime(sun.sunrise, tz)],
						['Solar noon', fmtTime(sun.solarNoon, tz)],
						['Sunset', fmtTime(sun.sunset, tz)],
						['Daylight', `${Math.floor((sun.sunset - sun.sunrise) / 3_600_000)} h ${Math.round(((sun.sunset - sun.sunrise) % 3_600_000) / 60_000)} min`],
						['Sun altitude', `${num(sun.sunAltitude, 1)}°`],
						['Moon', moonName(sun.moonPhase)],
						['Moon lit', `${num(sun.moonIllumination * 100)}%`]
					]
				: [];
		}
		if (!c) return [];
		switch (data.tile) {
			case 'temperature':
				return [['Now', deg(c.airTemp, u)], ['Feels like', deg(c.feelsLike, u)], ['Wet bulb', deg(c.wetBulb, u)], ['Delta T', c.deltaT === null ? '—' : `${num(u === 'us' ? c.deltaT * 1.8 : c.deltaT, 1)}°`], ['Air density', `${num(c.airDensity, 3)} kg/m³`]];
			case 'wind': {
				const w = live.wind;
				const calm = w ? isCalm(w.speed, u) : false;
				return [['Now', calm ? 'Calm' : withUnit(w?.speed, 'speed', u)], ['Direction', w && !calm ? `${compass(w.dir)} (${num(w.dir)}°)` : '—'], ['Average', withUnit(c.windAvg, 'speed', u)], ['Gust', withUnit(c.windGust, 'speed', u)], ['Lull', withUnit(c.windLull, 'speed', u)]];
			}
			case 'rain':
				return [['Today', withUnit(c.rainToday, 'rain', u)], ['Yesterday', withUnit(c.rainYesterday, 'rain', u)], ['Rate', withUnit(c.rainRate, 'rainRate', u)]];
			case 'humidity':
				return [['Humidity', c.humidity === null ? '—' : `${num(c.humidity)}%`], ['Dew point', deg(c.dewPoint, u)], ['Wet bulb', deg(c.wetBulb, u)], ['Delta T', c.deltaT === null ? '—' : `${num(u === 'us' ? c.deltaT * 1.8 : c.deltaT, 1)}°`]];
			case 'pressure':
				return [['Sea level', withUnit(c.pressure, 'pressure', u)], ['Trend', c.pressureTrend ?? '—'], ['Air density', `${num(c.airDensity, 3)} kg/m³`]];
			case 'uv':
				return [['UV index', c.uv === null ? '—' : `${num(c.uv, 1)} (${uvLabel(c.uv)})`], ['Solar radiation', `${num(c.solarRadiation)} W/m²`], ['Brightness', c.illuminance === null ? '—' : `${Math.round(c.illuminance).toLocaleString('en-US')} lux`]];
			case 'lightning':
				return [['Last hour', num(c.strikesLastHour)], ['Last strike', c.lastStrikeTime ? fmtDateTime(c.lastStrikeTime, tz) : 'None recorded'], ['Distance', withUnit(c.lastStrikeDistance, 'distance', u)]];
			default:
				return [];
		}
	});
</script>

<svelte:head><title>{tile.title} · Duffy WX</title></svelte:head>

<div class="page">
	<div>
		<a class="back" href="/" onclick={back}>‹ Back</a>
		<h1>{tile.title}</h1>
	</div>

	{#if data.tile === 'sun' && sun}
		<section class="card">
			<SunArc {sun} now={live.now} />
			<div class="moon"><Moon phase={sun.moonPhase} size={96} /></div>
		</section>
	{/if}

	<section class="card">
		<h2>Now</h2>
		{#if facts.length}
			<dl class="facts">
				{#each facts as [label, value] (label)}
					<div><dt>{label}</dt><dd>{value}</dd></div>
				{/each}
			</dl>
		{:else}
			<p class="muted">No current reading.</p>
		{/if}
	</section>

	{#if tile.metrics.length}
		<RangePicker {range} onchange={setRange} />
		{#each tile.metrics as metric (metric)}
			<section class="card">
				<h2>{metricInfo[metric].label}</h2>
				<HistoryChart {metric} {range} />
			</section>
		{/each}
	{/if}

	{#if related.length}
		<section class="card">
			<h2>Records</h2>
			<dl class="facts">
				{#each related as r (r.key)}
					<div><dt>{r.label}</dt><dd>{metricFormat(r.value, r.metric, u)}</dd><dt>{isDailyTotal(r.key) ? fmtDate(r.time, tz) : fmtDateTime(r.time, tz)}</dt></div>
				{/each}
			</dl>
		</section>
	{/if}

	<section class="card">
		<h2>What this means</h2>
		<p>{tile.note}</p>
	</section>
</div>

<style>
	.back { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; }
	.moon { display: flex; justify-content: center; margin-top: 12px; }
</style>
