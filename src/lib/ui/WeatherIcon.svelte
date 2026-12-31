<script lang="ts">
	import type { Condition } from '../types';
	import { conditionLabel } from './format';

	let { condition, night = false, size = 26 }: { condition: Condition; night?: boolean; size?: number } = $props();
	const cloudy = $derived(!['clear', 'haze', 'fog'].includes(condition));
</script>

<svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label={conditionLabel[condition]} fill="none" stroke-linecap="round" stroke-width="2">
	{#if condition === 'clear' || condition === 'haze' || condition === 'partly-cloudy'}
		<g transform={condition === 'partly-cloudy' ? 'translate(-4 -5) scale(.85) translate(3 3)' : ''}>
			{#if night}
				<path d="M20 6a10 10 0 1 0 6 15A9 9 0 0 1 20 6Z" fill="#b9c6e8" />
			{:else}
				<circle cx="16" cy="16" r="6" fill="#ffb625" />
				<path stroke="#ffb625" d="M16 4v3M16 25v3M4 16h3M25 16h3M7.5 7.5l2 2M22.500 22.500l2 2M24.5 7.5l-2 2M9.500 22.500l-2 2" />
			{/if}
		</g>
	{/if}
	{#if cloudy}
		<path d="M10 24a5.5 5.500 0 0 1-.5-11 7.500 7.500 0 0 1 14-.5A5.800 5.800 0 0 1 23 24Z" fill="#a9b8cc" transform={condition === 'cloudy' || condition === 'partly-cloudy' ? '' : 'translate(0 -4)'} />
	{/if}
	{#if condition === 'fog' || condition === 'haze'}
		<path stroke="#94a3b8" d={condition === 'fog' ? 'M5 11h18M8 17h20M4 23h19' : 'M5 26h22M9 30h14'} />
	{:else if condition === 'drizzle'}
		<path stroke="#3b9cff" d="M11 24v1M17 26v1M23 24v1" />
	{:else if condition === 'rain'}
		<path stroke="#3b9cff" d="M12 23l-2 6M18 23l-2 6M24 23l-2 6" />
	{:else if condition === 'storm'}
		<path fill="#ffb625" d="M17 18l-6 8h4l-2 6 8-9h-4l2-5Z" />
	{:else if condition === 'snow'}
		<path stroke="#6bb8ff" stroke-width="3" d="M11 25h.01M16 28h.01M22 25h.01" />
	{/if}
</svg>
