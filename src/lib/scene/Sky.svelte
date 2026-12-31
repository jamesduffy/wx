<!-- Sky, sun or moon, stars and every weather layer. Drawn in the 400x500 scene space. -->
<svelte:options namespace="svg" />

<script lang="ts">
	import type { SceneState } from '../types';
	import { drift, frac } from './motion';
	import { mix, skyColors } from './palette';

	let {
		scene,
		uid,
		sunX = 318,
		wide = false,
		framed = false,
		sunY,
		horizon = 330
	}: { scene: SceneState; uid: string; sunX?: number; sunY?: number; horizon?: number; wide?: boolean; framed?: boolean } = $props();

	/** how far weather has to reach; the open-air world is much wider than the window pane */
	const span = $derived(
		wide ? { from: -720, to: 1120 } : framed ? { from: -20, to: 420 } : { from: 60, to: 480 }
	);

	const c = $derived(scene.condition);
	const night = $derived(scene.dayPart === 'night');
	const colors = $derived(skyColors(scene.dayPart, c));
	const dir = $derived(drift(scene.windDir));
	const speed = $derived(Math.max(0, scene.windSpeed));

	const sunHeight = { day: 150, golden: 206, dawn: 250, dusk: 256, night: 140 };
	const cy = $derived(sunY ?? sunHeight[scene.dayPart]);

	const showOrb = $derived(c === 'clear' || c === 'partly-cloudy' || c === 'haze' || c === 'fog');
	const orbOpacity = $derived(c === 'fog' ? 0.45 : c === 'haze' ? 0.85 : 1);
	const sunFill = $derived(
		c === 'haze' ? '#ff8f4a' : scene.dayPart === 'day' ? '#ffdd55' : '#ffc25c'
	);

	// Lit part of the moon. Waning phases are the mirror image of waxing ones.
	const R = 27;
	const moonPath = $derived.by(() => {
		const p = ((scene.moonPhase % 1) + 1) % 1;
		const w = p <= 0.5 ? p : 1 - p;
		const rx = Math.abs(Math.cos(2 * Math.PI * w)) * R;
		const sweep = w < 0.25 ? 0 : 1;
		return `M0 ${-R}A${R} ${R} 0 0 1 0 ${R}A${rx.toFixed(2)} ${R} 0 0 ${sweep} 0 ${-R}Z`;
	});
	const waning = $derived(scene.moonPhase > 0.5);

	const stars = Array.from({ length: 260 }, (_, i) => ({
		x: frac(i, 0.7548776662) * 1400 - 500,
		y: frac(i, 0.569840291) * 390 - 120,
		r: 0.6 + frac(i, 0.3819) * 1.1,
		d: (frac(i, 0.2231) * 5).toFixed(2)
	}));

	type Cloud = [x: number, y: number, s: number, o: number];
	const cloudSets: Partial<Record<SceneState['condition'], Cloud[]>> = {
		clear: [[258, 208, 0.7, 0.55], [70, 238, 0.42, 0.4]],
		'partly-cloudy': [[250, 160, 0.85, 0.95], [40, 215, 0.6, 0.75], [330, 240, 0.5, 0.8]],
		cloudy: [[10, 40, 1.5, 0.35], [235, 70, 1.6, 0.6], [110, 165, 1.3, 0.7], [320, 180, 1.2, 0.85], [-20, 225, 1.1, 0.8], [210, 240, 1, 0.9]],
		drizzle: [[20, 30, 1.6, 0.4], [250, 60, 1.5, 0.65], [130, 150, 1.2, 0.6], [320, 175, 1.2, 0.75]],
		rain: [[0, 35, 1.8, 0.55], [220, 55, 1.9, 0.75], [110, 130, 1.4, 0.6], [330, 150, 1.4, 0.8]],
		storm: [[-10, 40, 2, 0.8], [210, 60, 2.1, 0.95], [100, 140, 1.5, 0.75], [330, 155, 1.5, 0.9]],
		snow: [[20, 45, 1.6, 0.4], [250, 75, 1.6, 0.55], [330, 180, 1.2, 0.6]],
		fog: [[230, 90, 1.4, 0.35]],
		haze: [[240, 190, 1, 0.3]]
	};
	const cloudFill = $derived.by(() => {
		let base = '#ffffff';
		if (c === 'cloudy') base = '#c3ced8';
		if (c === 'drizzle') base = '#a9b8c4';
		if (c === 'rain') base = '#7f91a3';
		if (c === 'storm') base = '#454c66';
		if (c === 'snow') base = '#e3e9f1';
		if (c === 'haze') base = '#e8c7a0';
		if (night) return mix(base, '#1b2450', 0.65);
		if (scene.dayPart === 'dusk') return mix(base, '#8a4a7a', 0.35);
		if (scene.dayPart === 'dawn') return mix(base, '#f09a90', 0.3);
		if (scene.dayPart === 'golden') return mix(base, '#ffc07a', 0.28);
		return base;
	});
	const clouds = $derived(
		(wide ? [-560, 0, 560] : [0]).flatMap((shift) => cloudSets[c]?.map(([x, y, s, o]) => [x + shift, y, s, o]) ?? []).map(([x, y, s, o]) => {
			const from = span.from - 120;
			const length = span.to + 120 - from;
			const duration = Math.max(18, 190 / (1 + speed / 2.5)) / (0.6 + s * 0.35) * (length / 720);
			const at = (((x - from) / length) % 1 + 1) % 1;
			return {
				x, y, s, o,
				style: `--a:${from - x}px;--b:${from + length - x}px;animation-duration:${duration.toFixed(1)}s;animation-delay:-${(duration * (dir > 0 ? at : 1 - at)).toFixed(1)}s;animation-direction:${dir > 0 ? 'normal' : 'reverse'}`
			};
		})
	);

	// Precipitation repeats every PERIOD units so the fall loops without a seam.
	const PERIOD = 125;
	const slant = $derived(Math.min(speed * 0.045, 0.7) * dir);
	const rain = $derived.by(() => {
		const count = c === 'drizzle' ? 16 : c === 'rain' ? 24 : c === 'storm' ? 30 : 0;
		const len = c === 'drizzle' ? 6 : c === 'storm' ? 20 : 15;
		let d = '';
		const width = span.to - span.from;
		const n = Math.round((count * width) / 800);
		for (let row = -2; row < 4; row++)
			for (let i = 0; i < n; i++) {
				const y = row * PERIOD + frac(i, 0.754877666) * PERIOD;
				const x = span.from + frac(i, 0.569840291) * width + slant * (row * PERIOD);
				const x0 = x + slant * frac(i, 0.754877666) * PERIOD;
				d += `M${x0.toFixed(1)} ${y.toFixed(1)}l${(slant * len).toFixed(1)} ${len}`;
			}
		return d;
	});
	const rainStyle = $derived(
		`--dx:${(slant * PERIOD).toFixed(1)}px;animation-duration:${(c === 'drizzle' ? 1.3 : 0.75) - Math.min(speed, 12) * 0.015}s`
	);
	const flakes = $derived(
		c === 'snow'
			? Array.from({ length: 6 }, (_, row) =>
					Array.from({ length: Math.round((span.to - span.from) / 28) }, (_, i) => ({
						x: span.from + frac(i, 0.569840291) * (span.to - span.from) + slant * frac(i, 0.754877666) * PERIOD,
						y: (row - 2) * PERIOD + frac(i, 0.754877666) * PERIOD,
						r: 1.4 + frac(i, 0.3819) * 2
					}))
				).flat()
			: []
	);
</script>

<defs>
	<linearGradient id="{uid}-sky" x1="0" y1="0" x2="0" y2={horizon} gradientUnits="userSpaceOnUse">
		<stop offset="0" stop-color={colors[0]} />
		<stop offset="0.52" stop-color={colors[1]} />
		<stop offset="1" stop-color={colors[2]} />
	</linearGradient>
	<radialGradient id="{uid}-glow">
		<stop offset="0" stop-color={night ? '#cdd9ff' : sunFill} stop-opacity="0.65" />
		<stop offset="1" stop-color={night ? '#cdd9ff' : sunFill} stop-opacity="0" />
	</radialGradient>
</defs>

<rect x={span.from} y="-700" width={span.to - span.from} height="1220" fill="url(#{uid}-sky)" />

{#if night && showOrb}
	<g fill="#ffffff" opacity={c === 'clear' ? 1 : 0.5}>
		{#each stars.filter((s) => s.x > span.from && s.x < span.to && s.y > 0) as s}
			<circle class="twinkle" cx={s.x} cy={s.y} r={s.r} opacity="0.75" style="animation-delay:-{s.d}s" />
		{/each}
	</g>
{/if}

{#if night && (showOrb || c === 'cloudy')}
	<g transform="translate({sunX} {cy})" opacity={showOrb ? orbOpacity : 0.4}>
		<circle r="62" fill="url(#{uid}-glow)" opacity="0.6" />
		<circle r={R} fill="#3a4675" />
		<g transform={waning ? 'scale(-1 1)' : undefined}><path d={moonPath} fill="#f6f1d8" /></g>
		<g fill="#8f8a78" opacity="0.18">
			<circle cx="-8" cy="-9" r="6" /><circle cx="9" cy="4" r="8" /><circle cx="-6" cy="13" r="4" />
		</g>
	</g>
{:else if showOrb}
	<g transform="translate({sunX} {cy})" opacity={orbOpacity}>
		<circle class="breathe" r="76" fill="url(#{uid}-glow)" />
		<path stroke={sunFill} stroke-width="8" stroke-linecap="round" opacity={c === 'clear' ? 0.9 : 0.5} d="M0-42V-52M0 42V52M-42 0H-52M42 0H52M-30-30L-37-37M30 30L37 37M-30 30L-37 37M30-30L37-37" />
		<circle r="32" fill={sunFill} />
		<circle r="23" fill="#fff2b3" opacity={c === 'haze' ? 0.15 : 0.6} />
	</g>
{/if}

{#each clouds as cl}
	<g class="cloud" style={cl.style}>
		<g transform="translate({cl.x} {cl.y}) scale({cl.s})" opacity={cl.o}>
			<!-- capsule clouds -->
			<g fill={cloudFill}>
				<rect x="-72" y="-6" width="144" height="34" rx="17" />
				<rect x="-48" y="-28" width="62" height="44" rx="22" />
				<rect x="-6" y="-18" width="56" height="36" rx="18" />
			</g>
		</g>
	</g>
{/each}

{#if c === 'storm'}
	<g class="bolt" transform="translate(356 168)">
		<path d="M4 0L-20 46H-4L-18 92L28 30H10L24 0Z" fill="#ffe98a" stroke="#fff8d6" stroke-width="2" stroke-linejoin="round" />
	</g>
{/if}

{#if rain}
	<g class="rain" style={rainStyle}>
		<path d={rain} fill="none" stroke="#dbeeff" stroke-linecap="round" stroke-width={c === 'drizzle' ? 1.5 : 2} opacity={c === 'drizzle' ? 0.6 : 0.55} />
	</g>
{/if}

{#if flakes.length}
	<g class="snow" style="--dx:{(slant * PERIOD).toFixed(1)}px" fill="#ffffff" opacity="0.9">
		{#each flakes as f}<circle cx={f.x} cy={f.y} r={f.r} />{/each}
	</g>
{/if}

<style>
	.cloud { animation: cross linear infinite; }
	@keyframes cross { from { transform: translateX(var(--a)); } to { transform: translateX(var(--b)); } }
	.rain { animation: fall linear infinite; }
	.snow { animation: fall 7s linear infinite; }
	@keyframes fall { from { transform: translate(0, 0); } to { transform: translate(var(--dx), 125px); } }
	.twinkle { animation: twinkle 5s ease-in-out infinite; }
	@keyframes twinkle { 50% { opacity: 0.2; } }
	.breathe { animation: breathe 8s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
	@keyframes breathe { 50% { transform: scale(1.08); } }
	.bolt { animation: bolt 6s steps(1) infinite; }
	@keyframes bolt { 8%, 12% { opacity: 0.15; } 10% { opacity: 1; } 55% { opacity: 0.7; } 58% { opacity: 1; } }
	@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style>
