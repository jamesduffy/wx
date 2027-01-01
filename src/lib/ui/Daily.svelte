<script lang="ts">
	import type { DayForecast } from '../types';
	import { conditionLabel, deg, fmtWeekday } from './format';
	import { useSettings } from './settings.svelte';
	import WeatherIcon from './WeatherIcon.svelte';

	let { days, currentTemp }: { days: DayForecast[]; currentTemp: number | null } = $props();
	const settings = useSettings();
	const list = $derived(days.slice(0, 10));
	const min = $derived(Math.min(...list.map((d) => d.low)));
	const max = $derived(Math.max(...list.map((d) => d.high)));
	const pct = (t: number) => Math.min(100, Math.max(0, ((t - min) / (max - min || 1)) * 100));
</script>

<ol>
	{#each list as d, i (d.time)}
		<li>
			<span class="day">{i === 0 ? 'Today' : fmtWeekday(d.time + 43_200_000, settings.timeZone)}</span>
			<span class="icon" title={conditionLabel[d.condition]}>
				<WeatherIcon condition={d.condition} />
				<small>{(d.precipProbability ?? 0) >= 10 ? `${Math.round(d.precipProbability ?? 0)}%` : ''}</small>
			</span>
			<span class="muted lo"><span class="sr-only">Low </span>{deg(d.low, settings.units)}</span>
			<span class="track">
				<i style:left="{pct(d.low)}%" style:right="{100 - pct(d.high)}%"></i>
				{#if i === 0 && currentTemp !== null}<b style:left="{pct(currentTemp)}%"></b>{/if}
			</span>
			<span class="hi"><span class="sr-only">High </span>{deg(d.high, settings.units)}</span>
		</li>
	{/each}
</ol>

<style>
	ol { list-style: none; margin: 0; padding: 0; }
	li { display: grid; grid-template-columns: 3.2rem 2.6rem 2.6rem 1fr 2.6rem; align-items: center; gap: 8px; padding: 5px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: 0; }
	.day { font-weight: 600; }
	.icon { display: flex; flex-direction: column; align-items: center; line-height: 1; }
	small { color: var(--accent); font-size: 0.7rem; min-height: 0.7rem; }
	.lo, .hi { text-align: right; }
	.hi { font-weight: 600; }
	.track { position: relative; height: 6px; border-radius: 3px; background: var(--track); }
	.track i { position: absolute; top: 0; bottom: 0; border-radius: 3px; min-width: 6px; background: linear-gradient(90deg, #38a8e8, #f5b83d); }
	.track b { position: absolute; top: -2px; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: var(--text); border: 2px solid var(--card-solid); box-sizing: border-box; }
</style>
