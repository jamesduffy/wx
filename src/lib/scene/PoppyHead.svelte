<svelte:options namespace="svg" />

<!--
  Poppy's head, about 140 x 125 units, centred on (0,0), in chunky flat shapes.
  view "front" faces us; "quarter" turns her nose to the left.
  Character sheet: white coat, tan ears and eye patches, white blaze, dark nose and muzzle,
  and the ear on her left (our right) folded over.
-->
<script lang="ts">
	import type { Tone } from './palette';

	export type Face = 'grin' | 'calm' | 'sleep';

	let {
		uid,
		t = (hex: string) => hex,
		view = 'front',
		face = 'calm',
		shades = false,
		hat = false
	}: {
		uid: string; t?: Tone; view?: 'front' | 'quarter'; face?: Face;
		shades?: boolean; hat?: boolean;
	} = $props();

	const coat = $derived(t('#fffaf3'));
	const muzzle = $derived(t('#f3e9e6'));
	const smudge = $derived(t('#b7a6ab'));
	const tan = $derived(t('#e2a45f'));
	const tanDark = $derived(t('#c4813f'));
	const pink = $derived(t('#eca3a0'));
	const ink = $derived(t('#3d3040'));

	const front = 'M-45-14C-45-42-28-55 0-55C28-55 45-42 45-14C45 8 48 18 44 30C38 47 22 56 0 56C-22 56-38 47-44 30C-48 18-45 8-45-14Z';
	const quarter = 'M-41-14C-41-42-23-55 4-55C31-55 47-42 47-14C47 8 50 18 46 30C40 47 25 56 4 56C-18 56-34 47-40 30C-44 18-41 8-41-14Z';
	const skull = $derived(view === 'front' ? front : quarter);
	const eyes = $derived(
		view === 'front'
			? [{ x: -20, y: -12, rx: 10.5, ry: 13 }, { x: 20, y: -12, rx: 10.5, ry: 13 }]
			: [{ x: -25, y: -15, rx: 8.5, ry: 11.5 }, { x: 5, y: -14, rx: 10.5, ry: 13 }]
	);
</script>

<!-- soft floppy ears with folded tips, behind the head; her left one (our right) folds further -->
	<g>
		<g class="ear-l">
			<g transform={view === 'front' ? undefined : 'translate(9 -5) rotate(8 -30 -40)'}>
				<path fill={tan} d="M-18-50C-32-62-54-70-68-61C-76-54-70-40-60-32C-52-26-44-22-36-18Z" />
				<path fill={pink} d="M-28-47C-40-57-54-61-62-55C-62-47-56-39-48-34C-42-33-34-36-28-47Z" />
				<!-- the tip tipping over -->
				<path fill={tanDark} d="M-68-61C-80-55-82-37-74-24C-71-20-67-22-64-28C-58-38-52-50-52-60C-57-65-63-64-68-61Z" />
			</g>
		</g>
		<g class="ear-r">
			<g transform={view === 'front' ? undefined : 'translate(-1 -2)'}>
				<path fill={tan} d="M18-50C32-64 56-70 70-59C78-50 74-38 62-30L38-18Z" />
				<path fill={pink} d="M30-48C40-56 52-60 60-56L44-38Z" />
				<!-- folded right over -->
				<path fill={tanDark} d="M70-59C58-62 46-52 41-36C38-24 40-14 46-12C52-12 60-20 68-24C78-30 84-44 80-52C78-57 74-60 70-59Z" />
			</g>
		</g>
	</g>

<clipPath id="{uid}-skull"><path d={skull} /></clipPath>
<path d={skull} fill={coat} />
<g clip-path="url(#{uid}-skull)">
	{#if view === 'front'}
		<path fill={tan} d="M-60-70H-4C-7-46-8-28-8-6C-8 9-20 20-33 18C-42 16-45 8-60 4ZM60-70H16C10-48 8-30 8-8C8 11 22 24 36 21C45 18 48 10 60 6Z" />
	{:else}
		<path fill={tan} d="M-60-70H-17C-19-44-16-32-18-8C-19 6-30 12-42 6L-60 0ZM70-70H1C-5-50-9-30-8-8C-7 12 8 28 27 25C43 22 45 8 70 4Z" />
	{/if}
</g>

<g fill={t('#f48f8a')} opacity="0.4">
	{#if view === 'front'}
		<ellipse cx="-35" cy="12" rx="8" ry="5" /><ellipse cx="35" cy="12" rx="8" ry="5" />
	{:else}
		<ellipse cx="26" cy="14" rx="9" ry="5.5" />
	{/if}
</g>

<!-- the face slides as one when she turns round -->
<g data-part="face">
<!-- soft muzzle, smoky around the nose, and the rounded nose -->
{#if view === 'front'}
	<rect x="-32" y="7" width="64" height="43" rx="20" fill={muzzle} />
	<rect x="-21" y="9" width="42" height="28" rx="13" fill={smudge} />
	{#if face === 'grin'}
		<path fill={t('#7a3347')} d="M-20 34H20C20 51 11 61 0 61C-11 61-20 51-20 34Z" />
		<path fill={t('#f2858f')} d="M-12 52C-9 45 9 45 12 52C9 58 5 61 0 61C-5 61-9 58-12 52Z" />
	{:else}
		<path fill="none" stroke={ink} stroke-width="3" stroke-linecap="round" d="M0 24V34M-13 38C-7 42-2 39 0 34C2 39 7 42 13 38" />
	{/if}
	<rect x="-17" y="7" width="34" height="21" rx="9" fill={ink} />
	<rect x="-10" y="10" width="13" height="5" rx="2.5" fill="#ffffff" opacity="0.35" />
{:else}
	<rect x="-70" y="3" width="80" height="40" rx="19" fill={muzzle} />
	<rect x="-70" y="3" width="44" height="28" rx="14" fill={smudge} />
	{#if face === 'grin'}
		<path fill={t('#7a3347')} d="M-56 36H-18C-20 52-28 60-38 60C-49 60-55 50-56 36Z" />
		<path fill={t('#f2858f')} d="M-48 48C-46 42-34 42-32 49C-34 62-46 62-48 48Z" />
	{:else}
		<path fill="none" stroke={ink} stroke-width="3" stroke-linecap="round" d="M-58 30C-46 35-30 34-18 31" />
	{/if}
	<rect x="-74" y="-1" width="30" height="22" rx="10" fill={ink} />
	<rect x="-68" y="2" width="12" height="5" rx="2.5" fill="#ffffff" opacity="0.35" />
{/if}
<g fill={t('#8d7a80')}>
	{#if view === 'front'}
		<circle cx="-24" cy="30" r="1.6" /><circle cx="-21" cy="37" r="1.4" /><circle cx="24" cy="30" r="1.6" /><circle cx="21" cy="37" r="1.4" />
	{:else}
		<circle cx="-38" cy="24" r="1.6" /><circle cx="-31" cy="28" r="1.4" /><circle cx="-30" cy="20" r="1.4" />
	{/if}
</g>

<!-- big oval eyes with expressive lids -->
{#each eyes as e, i}
	<g transform="translate({e.x} {e.y})">
		<!-- lashes flick out from the outer corner -->
		<g fill="none" stroke={ink} stroke-width="2.2" stroke-linecap="round" transform="scale({i ? 1 : -1} 1)">
			{#if face === 'sleep'}
				<path d="M{e.rx - 2} 1.5l3 0.5M{e.rx - 4} 4.5l2.2 2" />
			{:else}
				<path d="M{e.rx * 0.65} {-e.ry * 0.76}q2-.5 3-2.5M{e.rx * 0.92} {-e.ry * 0.4}q2 0 3.5-1.2" />
			{/if}
		</g>
		{#if face === 'sleep'}
			<path fill="none" stroke={ink} stroke-width="3.6" stroke-linecap="round" d="M{-e.rx + 1} 0Q0 {e.ry * 0.7} {e.rx - 1} 0" />
		{:else}
			<clipPath id="{uid}-eye{i}"><ellipse rx={e.rx} ry={e.ry} /></clipPath>
			<ellipse rx={e.rx} ry={e.ry} fill="#ffffff" />
			<g clip-path="url(#{uid}-eye{i})">
				<ellipse cx={view === 'front' ? (i ? -1 : 1) : -1.5} cy="2" rx={e.rx * 0.66} ry={e.ry * 0.68} fill={t('#6b3f22')} />
				<ellipse cx={view === 'front' ? (i ? -1 : 1) : -1.5} cy="2" rx={e.rx * 0.44} ry={e.ry * 0.5} fill={t('#24161c')} />
				<circle cx="2.5" cy="-2.5" r="2.8" fill="#ffffff" />
				{#if face === 'calm'}
					<!-- lids drop toward the outside: her gently worried look -->
					<path fill={tanDark} d={i ? 'M-14-18H14V-4L-14-10Z' : 'M-14-18H14V-10L-14-4Z'} />
				{:else}
					<ellipse cy={e.ry * 1.45} rx={e.rx * 1.5} ry={e.ry * 0.75} fill={tan} />
				{/if}
			</g>
		{/if}
	</g>
{/each}

{#if shades}
	<g transform={view === 'front' ? 'translate(0 -12)' : 'translate(-10 -15) scale(0.9 1)'}>
		<path fill="none" stroke={t('#ff6f61')} stroke-width="5" stroke-linecap="round" d="M-6-4H6M-35-6L-47-11M35-6L47-11" />
		<g fill={t('#2c3560')} stroke={t('#ff6f61')} stroke-width="4.5">
			<rect x="-37" y="-12" width="32" height="24" rx="10" /><rect x="5" y="-12" width="32" height="24" rx="10" />
		</g>
		<path d="M-30-7h9l-12 12zM12-7h9l-12 12z" fill="#ffffff" opacity="0.4" />
	</g>
{/if}

</g>

{#if hat}
	<!-- sou'wester -->
	<g transform={view === 'front' ? undefined : 'translate(4 0)'}>
		<path fill={t('#ffd23f')} d="M-32-40V-52C-32-78 32-78 32-52V-40Z" />
		<rect x="-52" y="-46" width="104" height="14" rx="7" fill={t('#ffbe26')} />
		<rect x="-32" y="-53" width="64" height="6" fill={t('#ff8d5c')} />
	</g>
{/if}
