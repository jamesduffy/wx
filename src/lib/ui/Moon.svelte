<script lang="ts">
	import { moonName } from './format';

	let { phase, size = 44 }: { phase: number; size?: number } = $props();
	// Northern-hemisphere view: waxing is lit on the right.
	const lit = $derived.by(() => {
		const k = Math.cos(2 * Math.PI * phase);
		const waxing = phase <= 0.5;
		const outer = waxing ? 1 : 0;
		const inner = (k > 0) === waxing ? 0 : 1;
		return `M0 -20 A20 20 0 0 ${outer} 0 20 A${Math.abs(k) * 20} 20 0 0 ${inner} 0 -20Z`;
	});
</script>

<svg width={size} height={size} viewBox="-22 -22 44 44" role="img" aria-label={moonName(phase)}>
	<circle r="20" fill="#3b4662" />
	<path d={lit} fill="#f1ecd2" />
</svg>
