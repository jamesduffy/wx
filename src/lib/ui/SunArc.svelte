<script lang="ts">
	import type { SunMoon } from '../types';
	import { fmtTime } from './format';
	import { useSettings } from './settings.svelte';

	let { sun, now }: { sun: SunMoon; now: number } = $props();
	const settings = useSettings();
	const f = $derived((now - sun.sunrise) / (sun.sunset - sun.sunrise || 1));
	const up = $derived(f >= 0 && f <= 1);
	const t = $derived(Math.min(1, Math.max(0, f)));
	const x = $derived(70 - 60 * Math.cos(Math.PI * t));
	const y = $derived(64 - 54 * Math.sin(Math.PI * t));
	const rise = $derived(fmtTime(sun.sunrise, settings.timeZone));
	const set = $derived(fmtTime(sun.sunset, settings.timeZone));
</script>

<svg viewBox="0 0 140 72" role="img" aria-label="Sunrise {rise}, sunset {set}">
	<path d="M10 64 A60 54 0 0 1 130 64" />
	<line x1="0" x2="140" y1="64" y2="64" />
	{#if up}<circle cx={x} cy={y} r="7" />{/if}
</svg>
<div class="times"><span>↑ {rise}</span><span>↓ {set}</span></div>

<style>
	svg { width: 100%; max-width: 220px; display: block; margin: 0 auto; }
	path { fill: none; stroke: var(--muted); stroke-dasharray: 3 4; }
	line { stroke: var(--line); }
	circle { fill: #ffb625; }
	.times { display: flex; justify-content: space-between; font-size: 0.8rem; }
</style>
