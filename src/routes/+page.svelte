<script lang="ts">
	import InstallPrompt from '#lib/pwa/InstallPrompt.svelte';
	import NotificationSettings from '#lib/pwa/NotificationSettings.svelte';
	import Scene from '#lib/scene/Scene.svelte';
	import { sceneFor } from '#lib/scene/select.ts';
	import AlertBanner from '#lib/ui/AlertBanner.svelte';
	import { useLive } from '#lib/ui/app-context.ts';
	import { conditionNow } from '#lib/ui/condition.ts';
	import Daily from '#lib/ui/Daily.svelte';
	import { ago, aqiLabel, compass, conditionLabel, deg, fmtTime, isCalm, moonName, num, uvLabel, val, withUnit } from '#lib/ui/format.ts';
	import Hourly from '#lib/ui/Hourly.svelte';
	import Moon from '#lib/ui/Moon.svelte';
	import RadarMap from '#lib/ui/RadarMap.svelte';
	import { useSettings } from '#lib/ui/settings.svelte.ts';
	import SunArc from '#lib/ui/SunArc.svelte';
	import Tile from '#lib/ui/Tile.svelte';
	import WindCompass from '#lib/ui/WindCompass.svelte';
	import { unitLabel } from '#lib/units.ts';

	const live = useLive();
	const settings = useSettings();

	const u = $derived(settings.units);
	const snap = $derived(live.snapshot);
	const c = $derived(snap?.current ?? null);
	const f = $derived(snap?.forecast ?? null);
	const today = $derived(f?.daily[0]);
	// The scene only needs re-deciding once a minute or when data changes.
	const minute = $derived(Math.floor(live.now / 60_000) * 60_000);
	const scene = $derived(snap ? sceneFor(snap, Math.max(minute, snap.generatedAt)) : null);
	const alerts = $derived(snap?.alerts.filter((a) => a.expires > minute) ?? []);
	const wind = $derived(live.wind);
	const stale = $derived(c !== null && live.now - c.time > 10 * 60_000);
	const conditionCode = $derived(snap ? conditionNow(snap, Math.max(minute, snap.generatedAt)) : null);
	const condition = $derived(conditionCode ? conditionLabel[conditionCode] : '');
	const calm = $derived(wind ? isCalm(wind.speed, u) : false);
	const radarDark = $derived(snap ? live.now < snap.sunMoon.sunrise || live.now > snap.sunMoon.sunset : false);
	const paired = $derived(!!f?.daily.length);
</script>

<svelte:head>
	<title>{c ? `${deg(c.airTemp, u)} ${condition} · ` : ''}Poppy WX</title>
	<meta name="description" content="Live conditions, forecast and history from our backyard weather station." />
</svelte:head>

<div class="home">
	<section class={['hero', (stale || live.offline) && 'stale']} aria-label="Current conditions">
		{#if scene}
			<div class="scene"><Scene {scene} moment={live.moment} paused={stale} /></div>
		{/if}
		<div class="readout">
			<h1 class="sr-only">Weather right now</h1>
			{#if c}
				<a class="temp" href="/detail/temperature">{deg(c.airTemp, u)}<span class="sr-only"> Temperature details</span></a>
				<p class="cond">{condition}{condition && c.feelsLike !== null ? ' · ' : ''}{c.feelsLike !== null ? `Feels like ${deg(c.feelsLike, u)}` : ''}</p>
				{#if today}<p>High {deg(today.high, u)} · Low {deg(today.low, u)}</p>{/if}
				<p class="updated">
					<span class={["dot", live.connected && !stale && !live.offline && "on"]} aria-hidden="true"></span>
					{live.offline ? 'Offline · last reading ' : stale ? 'Station quiet · last reading ' : 'Updated '}{ago(c.time, live.now)}
				</p>
			{:else}
				<p class="cond">Waiting for the station…</p>
			{/if}
		</div>
	</section>

	<div class="content">
		<AlertBanner {alerts} />

		<InstallPrompt />

		{#if f && f.hourly.length}
			<section class="card hourly">
				<h2>Next 24 hours</h2>
				<Hourly hours={f.hourly} days={f.daily} now={minute} />
			</section>
		{/if}

		{#if f && f.daily.length}
			<section class="card daily">
				<h2>10-day forecast</h2>
				<Daily days={f.daily} currentTemp={c?.airTemp ?? null} />
			</section>
		{:else if snap}
			<section class="card muted notice">The forecast is unavailable right now.</section>
		{/if}

		<div class="tiles">
			<Tile title="Wind" href="/detail/wind">
				{#if wind}
					<div class="center"><WindCompass dir={wind.dir} label={val(wind.speed, 'speed', u)} unit={unitLabel[u].speed} {calm} /></div>
					<span class="muted">{calm ? 'Calm' : `From ${compass(wind.dir)}`}{c?.windGust != null ? ` · gust ${withUnit(c.windGust, 'speed', u)}` : ''}</span>
				{:else}<span class="big">—</span>{/if}
			</Tile>

			<Tile title="Rain" href="/detail/rain">
				<span class="big">{withUnit(c?.rainToday, 'rain', u)}</span>
				<span class="muted">today</span>
				<span>{c?.rainRate == null ? '' : c.rainRate > 0 ? `Falling at ${withUnit(c.rainRate, 'rainRate', u)}` : 'Not raining'}</span>
				<span class="muted">Yesterday {withUnit(c?.rainYesterday, 'rain', u)}</span>
			</Tile>

			<Tile title="Humidity" href="/detail/humidity">
				<span class="big">{num(c?.humidity)}{c?.humidity == null ? '' : '%'}</span>
				<span class="meter"><i style:width="{c?.humidity ?? 0}%"></i></span>
				<span class="muted">Dew point {deg(c?.dewPoint, u)}</span>
			</Tile>

			<Tile title="Pressure" href="/detail/pressure">
				<span class="big">{val(c?.pressure, 'pressure', u)}</span>
				<span class="muted">{unitLabel[u].pressure}</span>
				{#if c?.pressureTrend}
					<span><span aria-hidden="true">{{ rising: '↗', steady: '→', falling: '↘' }[c.pressureTrend]}</span> {c.pressureTrend[0].toUpperCase() + c.pressureTrend.slice(1)}</span>
				{/if}
			</Tile>

			<Tile title="UV and solar" href="/detail/uv">
				<span class="big">{num(c?.uv, 1)}</span>
				<span>{c?.uv == null ? '' : uvLabel(c.uv)}</span>
				<span class="meter uv"><i style:width="{Math.min(100, ((c?.uv ?? 0) / 11) * 100)}%"></i></span>
				<span class="muted">{num(c?.solarRadiation)} W/m²</span>
			</Tile>

			<Tile title="Lightning" href="/detail/lightning">
				<span class="big">{num(c?.strikesLastHour)}</span>
				<span class="muted">strikes in the last hour</span>
				<span>
					{c?.lastStrikeTime
						? `Last: ${c.lastStrikeDistance === null ? '' : `${withUnit(c.lastStrikeDistance, 'distance', u)}, `}${ago(c.lastStrikeTime, live.now)}`
						: 'None recorded'}
				</span>
			</Tile>

			<Tile title="Air quality" href="/detail/air">
				{#if snap?.air}
					<span class="big">{num(snap.air.aqi)}</span>
					<span>{aqiLabel[snap.air.category]}</span>
					<span class="aqi"><i style:left="{Math.min(100, (snap.air.aqi / 300) * 100)}%"></i></span>
					<span class="muted">PM2.5 {num(snap.air.pm25, 1)} µg/m³</span>
				{:else}
					<span class="big">—</span>
					<span class="muted">No air sensor data</span>
				{/if}
			</Tile>

			<Tile title="Sun and moon" href="/detail/sun">
				{#if snap}
					<SunArc sun={snap.sunMoon} now={minute} />
					<div class="moon"><Moon phase={snap.sunMoon.moonPhase} size={32} /><span>{moonName(snap.sunMoon.moonPhase)}</span></div>
					<span class="sr-only">Solar noon {fmtTime(snap.sunMoon.solarNoon, settings.timeZone)}</span>
				{:else}<span class="big">—</span>{/if}
			</Tile>
		</div>

		<section class={['card', 'radar', paired && 'paired']}>
			<h2>Radar</h2>
			<RadarMap dark={radarDark} />
		</section>

		<details class="card notifications">
			<summary>Notifications</summary>
			<NotificationSettings />
		</details>

		<p class="links"><a href="/history">History and records</a> · <a href="/station">Station health and how it works</a></p>
	</div>
</div>

<style>
	.home { max-width: 1200px; margin: 0 auto; }
	.hero { position: relative; height: 64svh; min-height: 440px; max-height: 720px; overflow: hidden; background: #25476f; }
	.scene { position: absolute; inset: 0; }
	/* The scene fits itself to any shape, keeping the ground (and Poppy) in view. */
	.scene :global(svg:first-child) { width: 100%; height: 100%; display: block; }
	.readout {
		position: absolute; inset: 0 0 auto; padding: 14px 18px 48px; color: #fff; pointer-events: none;
		background: linear-gradient(rgb(5 12 28 / 0.66), rgb(5 12 28 / 0.38) 65%, transparent);
		text-shadow: 0 1px 3px rgb(0 0 0 / 0.6);
	}
	.readout p { margin: 0; font-size: 1rem; }
	.temp { display: inline-block; pointer-events: auto; color: #fff; text-decoration: none; font-size: clamp(4.5rem, 24vw, 7.5rem); font-weight: 250; line-height: 1; letter-spacing: -0.03em; }
	.cond { font-weight: 600; }
	.updated { display: flex; align-items: center; gap: 6px; font-size: 0.8rem !important; margin-top: 4px !important; }
	.dot { width: 8px; height: 8px; border-radius: 50%; background: #ffb625; }
	.dot.on { background: #4be38a; }
	/* Old readings look old. */
	.stale .temp { opacity: 0.6; }
	.stale .scene { filter: saturate(0.35) brightness(0.85); }
	.content { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 12px; }
	.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
	.center { display: flex; justify-content: center; }
	.meter, .aqi { position: relative; display: block; height: 6px; border-radius: 3px; background: var(--track); margin: 2px 0; }
	.meter i { display: block; height: 100%; border-radius: 3px; background: var(--accent); }
	.meter.uv i { background: var(--accent-warm); }
	.aqi { background: linear-gradient(90deg, #2faa4a 0 16%, #e8c21c 24%, #ee7d1b 40%, #d8342c 56%, #8a3fa0 75%, #7e1f2e); }
	.aqi i { position: absolute; top: -3px; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%; background: #fff; border: 2px solid #111; }
	.moon { display: flex; align-items: center; gap: 8px; font-size: 0.85rem; }
	summary { cursor: pointer; font-weight: 600; min-height: 44px; padding: 10px 0; }
	.notifications { padding-top: 4px; padding-bottom: 4px; }
	/* The disclosure already says "Notifications". */
	.notifications :global(.notify h2) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.radar { display: flex; flex-direction: column; }
	.links { text-align: center; font-size: 0.9rem; }
	.links a { display: inline-block; padding: 12px 4px; }

	@media (min-width: 640px) {
		.tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); }
	}
	@media (min-width: 960px) {
		/* A wide banner across the top, so she has room to run. */
		.hero { margin: 0 12px; height: min(58svh, 560px); border-radius: 24px; }
		/* The shade covers the whole banner and fades to nothing, so it has no edge. */
		.readout { inset: 0; padding: 22px 28px; background: radial-gradient(640px 430px at 0 0, rgb(5 12 28 / 0.68), rgb(5 12 28 / 0.4) 50%, transparent); }
		/* Hours across the top, then the ten days beside the radar, matched in height. */
		.content { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.content > :global(*) { grid-column: 1 / -1; }
		.daily { grid-column: 1; }
		.radar.paired { grid-column: 2; }
		.tiles { order: 1; }
		.notifications { order: 2; }
		.links { order: 3; }
		.tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); }
	}
	/* A phone on its side: keep the ground, and her, above the fold. */
	@media (orientation: landscape) and (max-height: 520px) {
		.hero { height: calc(100svh - 150px); min-height: 220px; }
		.temp { font-size: 4rem; }
		.readout { padding-top: 8px; }
	}
</style>
