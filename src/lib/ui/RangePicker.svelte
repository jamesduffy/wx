<script lang="ts">
	import type { Range } from '../types';
	let { range = $bindable() }: { range: Range } = $props();
	const ranges: [Range, string][] = [['24h', '24 h'], ['7d', '7 d'], ['30d', '30 d'], ['1y', '1 y'], ['all', 'All']];
</script>

<div role="group" aria-label="Time range">
	{#each ranges as [value, label] (value)}
		<button type="button" aria-pressed={range === value} onclick={() => (range = value)}>{label}</button>
	{/each}
</div>

<style>
	div { display: flex; flex-wrap: wrap; gap: 6px; }
</style>
