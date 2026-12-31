<script lang="ts">
	import type { WeatherAlert } from '../types';
	import { fmtDateTime } from './format';
	import { useSettings } from './settings.svelte';

	let { alerts }: { alerts: WeatherAlert[] } = $props();
	const settings = useSettings();
</script>

{#each alerts as a (a.id)}
	<details class={[(a.severity === 'Extreme' || a.severity === 'Severe') && "severe"]}>
		<summary>
			<strong><span aria-hidden="true">⚠ </span>{a.event}</strong>
			<span>until {fmtDateTime(a.expires, settings.timeZone)}</span>
		</summary>
		<p>{a.headline}</p>
		<p class="text">{a.description}</p>
		{#if a.instruction}<p class="text"><strong>{a.instruction}</strong></p>{/if}
	</details>
{/each}

<style>
	details { background: #ffd98a; color: #2b1d00; border-radius: 16px; padding: 10px 14px; }
	details.severe { background: #a3161a; color: #fff; }
	summary { cursor: pointer; }
	summary span { font-size: 0.85rem; }
	p { margin: 8px 0 0; font-size: 0.9rem; }
	.text { white-space: pre-line; }
</style>
