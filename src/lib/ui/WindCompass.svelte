<script lang="ts">
	import { untrack } from 'svelte';
	import { compass } from './format';

	let { dir, label, unit, calm = false, size = 132 }: { dir: number; label: string; unit: string; calm?: boolean; size?: number } = $props();

	// Accumulate the angle so the needle always turns the short way round.
	let angle = $state(untrack(() => dir));
	$effect(() => {
		const target = dir;
		untrack(() => (angle += ((((target - angle) % 360) + 540) % 360) - 180));
	});
</script>

<svg width={size} height={size} viewBox="-60 -60 120 120" role="img" aria-label={calm ? 'Wind calm' : `Wind ${label} ${unit} from ${compass(dir)}`}>
	<circle r="56" class="ring" />
	{#each Array.from({ length: 36 }, (_, i) => i * 10) as t (t)}
		<line y1="-56" y2={t % 90 === 0 ? -49 : -52} transform="rotate({t})" class="tick" />
	{/each}
	<text y="-39">N</text><text x="42" y="3.500">E</text><text y="46">S</text><text x="-42" y="3.500">W</text>
	{#if calm}
		<text class="speed" y="8">Calm</text>
	{:else}
		<g class="needle" style:transform="rotate({angle}deg)"><path d="M0 -40 L-7 -55 L0 -51 L7 -55 Z" /></g>
		<text class="speed" y="4">{label}</text>
		<text class="unit" y="18">{unit}</text>
	{/if}
</svg>

<style>
	.ring { fill: none; stroke: var(--track); stroke-width: 2; }
	.tick { stroke: var(--muted); stroke-width: 1; opacity: 0.6; }
	text { text-anchor: middle; font-size: 10px; fill: var(--muted); }
	.speed { font-size: 24px; font-weight: 700; fill: var(--text); }
	.unit { font-size: 9px; }
	.needle { transition: transform 0.8s ease; }
	.needle path { fill: var(--accent); }
	@media (prefers-reduced-motion: reduce) { .needle { transition: none; } }
</style>
