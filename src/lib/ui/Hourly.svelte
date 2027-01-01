<script lang="ts">
	import type { HourForecast, DayForecast } from '../types';
	import { deg, fmtHour } from './format';
	import { useSettings } from './settings.svelte';
	import WeatherIcon from './WeatherIcon.svelte';

	let { hours, days, now }: { hours: HourForecast[]; days: DayForecast[]; now: number } = $props();
	const settings = useSettings();
	const W = 58;
	const next = $derived(hours.filter((h) => h.time > now - 3_600_000).slice(0, 24));
	const lo = $derived(Math.min(...next.map((h) => h.airTemp)));
	const hi = $derived(Math.max(...next.map((h) => h.airTemp)));
	const y = (t: number) => 46 - ((t - lo) / (hi - lo || 1)) * 28;
	const path = $derived(next.map((h, i) => `${i ? 'L' : 'M'}${i * W + W / 2} ${y(h.airTemp).toFixed(1)}`).join(''));
	const isNight = (t: number) => days.length > 0 && !days.some((d) => t >= d.sunrise && t <= d.sunset);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="scroll" tabindex="0" role="region" aria-label="Next 24 hours, scrollable">
	<div class="strip" style:width="{next.length * W}px">
		<ol>
			{#each next as h (h.time)}
				<li style:width="{W}px">
					<span class="muted">{h.time <= now && now < h.time + 3_600_000 ? 'Now' : fmtHour(h.time, settings.timeZone)}</span>
					<WeatherIcon condition={h.condition} night={isNight(h.time)} />
					<span class="curve-gap"><span class="temp" style:top="{y(h.airTemp) - 20}px">{deg(h.airTemp, settings.units)}</span></span>
					<span class={["pop", (h.precipProbability ?? 0) < 10 && "dim"]}>
						<span class="bar"><i style:height="{h.precipProbability ?? 0}%"></i></span>
						{#if h.precipProbability == null}
							<span aria-hidden="true">—</span><span class="sr-only">Chance of rain unknown</span>
						{:else}
							{Math.round(h.precipProbability)}%<span class="sr-only"> chance of rain</span>
						{/if}
					</span>
				</li>
			{/each}
		</ol>
		<svg width={next.length * W} height="56" aria-hidden="true"><path d={path} /></svg>
	</div>
</div>

<style>
	.scroll { overflow-x: auto; scrollbar-width: thin; }
	.strip { position: relative; }
	ol { display: flex; margin: 0; padding: 0; list-style: none; }
	li { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 0.8rem; flex: none; }
	.curve-gap { position: relative; height: 56px; width: 100%; }
	.temp { position: absolute; left: 0; right: 0; text-align: center; font-weight: 600; font-size: 0.9rem; }
	/* 0.8rem label + 4 + 26px icon + 4 */
	svg { position: absolute; left: 0; top: calc(1.2rem + 34px); pointer-events: none; }
	path { fill: none; stroke: var(--accent-warm); stroke-width: 2.5; stroke-linejoin: round; }
	.pop { display: flex; flex-direction: column; align-items: center; gap: 3px; color: var(--accent); font-size: 0.72rem; }
	.pop.dim { color: var(--muted); }
	.bar { display: flex; align-items: flex-end; width: 6px; height: 24px; border-radius: 3px; background: var(--track); overflow: hidden; }
	.bar i { display: block; width: 100%; background: var(--accent); }
</style>
