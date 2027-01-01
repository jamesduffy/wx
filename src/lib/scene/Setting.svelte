<!--
  The world she moves through: a meadow, a path under cypresses, or the living
  room. Drawn far wider than a phone shows, so wide screens see more of it.
  `front` layers sit over her when she is inside a chair, bed or pool.
-->
<svelte:options namespace="svg" />

<script lang="ts">
	import type { SceneState } from '../types';
	import Sky from './Sky.svelte';
	import { drift, frac } from './motion';
	import { toneFor } from './palette';
	import { SPOTS } from './world';

	let { scene, uid, framed }: { scene: SceneState; uid: string; framed: boolean } = $props();

	const night = $derived(scene.dayPart === 'night');
	const t = $derived(toneFor(scene.dayPart, scene.condition));
	const indoor = $derived(
		toneFor(scene.dayPart === 'golden' || night ? scene.dayPart : 'day', scene.condition, night ? 0.75 : 0.5)
	);
	const lean = $derived(Math.min(scene.windSpeed, 14) * 0.6 * drift(scene.windDir));
	const snowy = $derived(scene.condition === 'snow');
	const wet = $derived(['rain', 'drizzle', 'storm'].includes(scene.condition));

	const scatter = (n: number, x0: number, x1: number, y0: number, y1: number, seed: number) =>
		Array.from({ length: n }, (_, i) => ({
			x: x0 + frac(i + seed, 0.754877666) * (x1 - x0),
			y: y0 + frac(i + seed, 0.569840291) * (y1 - y0),
			h: 5 + frac(i + seed, 0.3819) * 6
		}));
	const tufts = scatter(170, -640, 1040, 340, 500, 3);
	const blooms = scatter(150, -640, 1040, 344, 500, 71);
	const edges = [...scatter(60, -640, 1040, 362, 376, 11), ...scatter(70, -640, 1040, 488, 502, 40)];
</script>

{#snippet grass(list: { x: number; y: number; h: number }[], color: string)}
	<g fill="none" stroke={color} stroke-width="1.8" stroke-linecap="round">
		{#each list as g}
			<path d="M{g.x - 3} {g.y}q0 {-g.h * 0.6} {lean - 2} {-g.h}M{g.x} {g.y}q0 {-g.h * 0.8} {lean} {-g.h * 1.35}M{g.x + 3} {g.y}q0 {-g.h * 0.6} {lean + 3} {-g.h * 0.9}" />
		{/each}
	</g>
{/snippet}

<!-- Monterey cypress as stacked soft slabs on a leaning trunk. -->
{#snippet cypress(x: number, y: number, s: number, flip: number, color: string, top: string)}
	<g transform="translate({x} {y}) scale({s * flip} {s})">
		<path d="M0 0L20-150M12-78L-22-104M17-116L46-134" fill="none" stroke={t('#a97c68')} stroke-width="13" stroke-linecap="round" />
		<g class="sway">
			{#each [[-62, -122, 78, 28], [14, -150, 72, 28], [-34, -184, 90, 34]] as [sx, sy, w, h]}
				<rect x={sx} y={sy} width={w} height={h} rx={h / 2} fill={color} />
				<rect x={sx + 12} y={sy - h * 0.3} width={w * 0.6} height={h * 0.7} rx={h * 0.35} fill={color} />
				<rect x={sx + 18} y={sy - h * 0.1} width={w * 0.36} height="7" rx="3.5" fill={top} />
			{/each}
		</g>
	</g>
{/snippet}

<!-- round lollipop tree -->
{#snippet bush(x: number, y: number, r: number, color: string, top: string)}
	<rect x={x - r * 0.18} y={y} width={r * 0.36} height={r * 1.6} rx={r * 0.18} fill={t('#a97c68')} />
	<rect x={x - r} y={y - r * 1.25} width={r * 2} height={r * 2.2} rx={r} fill={color} />
	<circle cx={x - r * 0.3} cy={y - r * 0.6} r={r * 0.28} fill={top} />
{/snippet}

{#if scene.setting === 'window'}
	<!-- Indoors. The wall stays deep and plain so the temperature reads on top of it. -->
	<!--
	  One sky behind a wall with holes in it. No clip paths: resvg aborts on a faded
	  group that falls wholly outside its clip, which clouds and stars often do.
	-->
	<g transform="translate(0 -26)">
		<Sky {scene} uid="{uid}-w" sunX={290} sunY={196} wide={!framed} {framed} />
	</g>
	<path fill={t('#8fd0b4')} d="M-260 314V266C-228 238-188 270-152 250L-100 262V314ZM190 314V262C220 238 252 274 280 256C300 244 320 254 344 248V314Z" />
	<path fill={t(snowy ? '#e4ecf1' : '#9dd469')} d="M-260 314V276C-210 262-160 290-100 270V314ZM190 314V274C230 262 290 286 344 272V314Z" />
	<path fill={indoor(night ? '#4a5aa0' : '#4d8c96')} fill-rule="evenodd" d="M-720-700H1120V520H-720ZM-236 168h116v118h-116ZM202 168h116v118H202Z" />
	{#each [-250, 188] as wx}
		<rect x={wx + 7} y="161" width="130" height="132" rx="12" fill="none" stroke={indoor('#fff0d8')} stroke-width="14" />
		<g fill={indoor('#fff0d8')}>
			<rect x={wx + 69} y="164" width="6" height="126" />
			<rect x={wx + 10} y="224" width="124" height="5" />
			<rect x={wx - 8} y="288" width="160" height="12" rx="5" />
		</g>
	{/each}
	<!-- shelf, pictures and lamp, for the wide view -->
	<g transform="translate(0 -26)">
		<rect x="-60" y="268" width="96" height="9" rx="4" fill={indoor('#e3a56a')} />
		<rect x="-48" y="240" width="14" height="28" rx="3" fill={indoor('#ef7f6a')} /><rect x="-32" y="246" width="12" height="22" rx="3" fill={indoor('#ffd23f')} />
		<circle cx="10" cy="255" r="13" fill={indoor('#54b08a')} />
		{#each [[420, 214, 62, 78], [496, 236, 56, 50], [-440, 230, 70, 56]] as [px, py, pw, ph]}
			<rect x={px} y={py} width={pw} height={ph} rx="8" fill={indoor('#fff0d8')} />
			<rect x={px + 7} y={py + 7} width={pw - 14} height={ph - 14} rx="4" fill={indoor('#8fd0b4')} />
			<circle cx={px + pw * 0.62} cy={py + ph * 0.4} r={ph * 0.13} fill={indoor('#ffd23f')} />
		{/each}
		<path d="M612 368V250" stroke={indoor('#fff0d8')} stroke-width="7" />
		<path d="M586 258L598 222H626L638 258Z" fill={indoor('#ffd9a0')} />
	</g>
	<rect x="-720" y="342" width="1840" height="178" fill={indoor('#e3a56a')} />
	<path d="M-720 368H1120M-720 406H1120M-720 452H1120M-500 342V368M-180 342V368M70 342V368M390 342V368M660 342V368M-330 368V406M-20 368V406M250 368V406M540 368V406M-440 406V452M-120 406V452M170 406V452M450 406V452M-260 452V500M60 452V500M350 452V500M640 452V500" stroke={indoor('#cd8d55')} stroke-width="1.5" fill="none" />
	<rect x="-720" y="334" width="1840" height="10" fill={indoor('#fff0d8')} />
	<ellipse cx="196" cy="440" rx="196" ry="56" fill={indoor('#ffd9a0')} />
	<ellipse cx="196" cy="440" rx="172" ry="47" fill="none" stroke={indoor('#ef7f6a')} stroke-width="4" stroke-dasharray="2 14" stroke-linecap="round" />
	{#each [6, 556] as px}
		<g transform="translate({px} 362)">
			<g class="sway" fill={indoor('#54b08a')}>
				<path d="M0-22C-30-40-34-76-18-92C-4-72 2-46 0-22ZM2-24C0-60 14-94 34-102C38-72 24-42 2-24ZM0-20C16-42 40-50 54-42C42-22 20-16 0-20ZM-2-20C-18-32-36-30-44-20C-30-10-14-12-2-20Z" />
			</g>
			<path d="M-18-24H20L14 14H-12Z" fill={indoor('#ef8d6b')} />
			<rect x="-21" y="-29" width="44" height="9" rx="3" fill={indoor('#ffa985')} />
		</g>
	{/each}
	<!-- the famous tiny chair -->
	<g transform="translate({SPOTS.chair.x} {SPOTS.chair.y})">
		<ellipse cy="6" rx="72" ry="9" fill="#2a1410" opacity="0.2" />
	</g>
	<!-- Things with an id are drawn again, over her, when she is behind them. -->
	<g id="{uid}-chair" transform="translate({SPOTS.chair.x} {SPOTS.chair.y})">
		<rect x="-52" y="-88" width="104" height="72" rx="24" fill={indoor('#8f86b5')} />
		<rect x="-38" y="-78" width="76" height="9" rx="4.5" fill={indoor('#a69ecb')} />
		<rect x="-58" y="-36" width="116" height="40" rx="14" fill={indoor('#7d74a3')} />
		<rect x="-68" y="-54" width="30" height="62" rx="15" fill={indoor('#a199c6')} />
		<rect x="38" y="-54" width="30" height="62" rx="15" fill={indoor('#a199c6')} />
	</g>
	<!-- her bed -->
	<g id="{uid}-bed" transform="translate({SPOTS.bed.x} {SPOTS.bed.y})">
		<ellipse cy="6" rx="76" ry="19" fill={indoor('#4fa8b8')} />
		<ellipse cy="1" rx="62" ry="13" fill={indoor('#ffe3bd')} />
	</g>
	<!-- toy basket -->
	<g id="{uid}-basket" transform="translate(486 398)">
		<circle cx="-14" cy="-6" r="13" fill={indoor('#ef7f6a')} /><circle cx="12" cy="-10" r="11" fill={indoor('#ffd23f')} />
		<path d="M-32-4H32L24 30H-24Z" fill={indoor('#cd8d55')} />
	</g>
	{#if night}
		<defs>
			<radialGradient id="{uid}-lamp">
				<stop offset="0" stop-color="#ffce7a" stop-opacity="0.42" />
				<stop offset="1" stop-color="#ffce7a" stop-opacity="0" />
			</radialGradient>
		</defs>
		<circle cx="20" cy="400" r="210" fill="url(#{uid}-lamp)" />
	{/if}
{:else}
	<Sky {scene} {uid} wide={!framed} framed={framed} />
	<path fill={t(snowy ? '#cfe0ee' : '#8fd0b4')} d="M-720 356V294C-640 246-560 256-500 288C-440 248-340 246-280 292C-200 242-90 256-40 294C30 238 110 244 170 286C230 248 320 238 390 288C460 244 560 252 610 292C690 244 780 248 840 290C920 246 1040 256 1120 296V356Z" />
	{#if scene.setting === 'trail'}
		{#each [[-560, 0.7], [-330, 0.95], [-128, 0.62], [30, 0.74], [372, 0.94], [318, 0.52], [560, 0.7], [790, 0.92], [1000, 0.6]] as [cx, cs], i}
			{@render cypress(cx, 342, cs, i % 2 ? -1 : 1, t(i % 2 ? '#34876f' : '#3f9a80'), t(i % 2 ? '#58ab8a' : '#62b795'))}
		{/each}
		{#each [-440, -220, 128, 250, 470, 690, 900] as bx, i}
			{@render bush(bx, 316, 11 + (i % 3) * 4, t('#4fa88c'), t('#72c2a0'))}
		{/each}
	{:else}
		{#each [[-600, 22], [-520, 14], [-300, 25], [-236, 16], [-60, 13], [196, 12], [228, 19], [356, 25], [398, 14], [580, 22], [760, 15], [806, 24], [1020, 20]] as [bx, r], i}
			{@render bush(bx, 310 - r * 0.3, r, t(i % 2 ? '#66b98a' : '#4fa88c'), t(i % 2 ? '#8ad1a2' : '#72c2a0'))}
		{/each}
	{/if}
	<path fill={t(snowy ? '#e6f0f8' : '#a9da72')} d="M-720 332C-460 306-260 348 0 328C200 312 330 344 520 326C760 304 940 344 1120 322V520H-720Z" />
	{#if scene.setting === 'trail'}
		<!-- a sandy path to run along -->
		<path fill={t(snowy ? '#d5dfea' : '#f0c490')} d="M-720 386C-420 366-180 398 90 382C320 368 520 398 760 380C920 368 1040 384 1120 376V486C900 498 760 476 540 488C300 502 120 476-100 488C-360 502-540 478-720 490Z" />
		<g fill={t(snowy ? '#c2cfde' : '#e3b07a')}>
			{#each scatter(56, -640, 1040, 394, 478, 23) as p}<ellipse cx={p.x} cy={p.y} rx={p.h} ry={p.h * 0.34} />{/each}
		</g>
		{@render grass(edges, t(snowy ? '#c3d6e8' : '#69aa45'))}
	{:else}
		<path fill={t(snowy ? '#f2f8fc' : '#95cf63')} d="M-720 404C-440 378-240 430-40 404C180 378 380 426 620 400C820 380 960 418 1120 396V520H-720Z" />
		{@render grass(tufts, t(snowy ? '#c3d6e8' : '#6fb04a'))}
		{#if !snowy}
			{#each blooms as f, i}
				{#if i % 3 === 0}
					<g transform="translate({f.x} {f.y})">
						<g fill={t(i % 2 ? '#ffffff' : '#ffc2d4')}><circle cx="-2.6" r="2.4" /><circle cx="2.6" r="2.4" /><circle cy="-2.6" r="2.4" /><circle cy="2.6" r="2.4" /></g>
						<circle r="2" fill={t('#ffd23f')} />
					</g>
				{/if}
			{/each}
		{/if}
		<!-- her shade tree -->
		<g transform="translate({SPOTS.shade.x - 52} 378)">
			<ellipse cx="46" cy="18" rx="74" ry="14" fill="#1f4a30" opacity="0.22" />
			<path d="M0 16V-92M0-50L26-76" stroke={t('#a97c68')} stroke-width="15" stroke-linecap="round" fill="none" />
			<g class="sway">
				<rect x="-58" y="-168" width="112" height="86" rx="43" fill={t('#4fa88c')} />
				<rect x="-4" y="-146" width="86" height="64" rx="32" fill={t('#66b98a')} />
				<circle cx="-22" cy="-142" r="12" fill={t('#8ad1a2')} />
			</g>
		</g>
	{/if}
	{#if wet}
		{#each [...SPOTS.puddles, { x: -240, y: 440 }, { x: 560, y: 462 }] as p}
			<ellipse cx={p.x} cy={p.y + 2} rx="46" ry="10" fill={t('#8fc4e4')} />
			<ellipse cx={p.x - 10} cy={p.y} rx="22" ry="3.5" fill={t('#d5eefb')} />
		{/each}
	{/if}
	{#if scene.mood === 'hot'}
		<g id="{uid}-pool" transform="translate({SPOTS.pool.x} {SPOTS.pool.y})">
			<ellipse cy="4" rx="68" ry="19" fill={t('#ff8d7a')} />
			<ellipse cy="0" rx="58" ry="13" fill={t('#8fe0f4')} />
		</g>
	{/if}
{/if}

<style>
	.sway { animation: sway 6s ease-in-out infinite; transform-box: fill-box; transform-origin: bottom; }
	@keyframes sway { 50% { transform: skewX(-1.6deg); } }
	@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style>
