<svelte:options namespace="svg" />

<!--
  The rig's drawing. Everything that moves carries a data-part attribute so the
  animator can rewrite its transform without re-rendering.
-->
<script lang="ts">
	import type { Outfit } from '../types';
	import type { Tone } from './palette';
	import PoppyHead, { type Face } from './PoppyHead.svelte';
	import type { solve } from './rig';
	import { BONE } from './rig';

	let {
		pose, outfit, uid, t, view, face, lookBack
	}: {
		pose: ReturnType<typeof solve>; outfit: Outfit; uid: string; t: Tone;
		view: 'side' | 'front'; face: Face; lookBack: boolean;
	} = $props();

	const coat = $derived(t('#fffaf3'));
	const far = $derived(t('#d9cddc'));
	const shade = $derived(t('#e4d6de'));
	const tan = $derived(t('#e2a45f'));
	const freckle = $derived(t('#c9a7a1'));

	const rain = $derived(outfit === 'raincoat');
	const dressed = $derived(rain || outfit === 'sweater');
	const cloth = $derived(t(rain ? '#ffd23f' : '#ee6a6e'));
	const clothDark = $derived(t(rain ? '#f0a81c' : '#c94558'));
	const clothLight = $derived(t(rain ? '#ffe792' : '#ffd9b8'));
	const from = $derived(rain ? -52 : -26);
</script>

{#snippet limb(i: number, fill: string, edge: string, outline: number, front: boolean)}
<g data-part="leg{i}">
	<g data-part="upper{i}" transform={pose.legs[i].upper}>
		<line data-edge x2={BONE} stroke={edge} opacity={outline} stroke-width="27" stroke-linecap="round" />
		<line data-fill="stroke" x2={BONE} stroke={fill} stroke-width="22" stroke-linecap="round" />
		{#if dressed && front}<line x2={BONE - 4} stroke={cloth} stroke-width="27" stroke-linecap="round" />{/if}
	</g>
	<g data-part="lower{i}" transform={pose.legs[i].lower}>
		<line data-edge x1="4" x2={BONE} stroke={edge} opacity={outline} stroke-width="21" stroke-linecap="round" />
		<line data-fill="stroke" x2={BONE} stroke={fill} stroke-width="17" stroke-linecap="round" />
		{#if dressed && front}
			<line x2="10" stroke={cloth} stroke-width="22" stroke-linecap="round" />
			<line x1="10" x2="17" stroke={clothDark} stroke-width="22" />
		{/if}
	</g>
	<g data-part="paw{i}" transform={pose.legs[i].paw}>
		<rect data-fill="fill" data-paw x="-10" y="-7" width="26" height="16" rx="8" fill={fill} stroke={edge} stroke-opacity={outline} stroke-width="2" />
		<path data-toes d="M8 8V3M1 9V4" stroke={freckle} stroke-width="2.2" stroke-linecap="round" />
	</g>
</g>
{/snippet}

{@render limb(0, far, shade, 0, false)}
{@render limb(1, far, shade, 0, true)}

<g data-part="tail" transform={pose.tail}>
	<path data-part="tail0" d="M0 0C-20-2-34-16-36-42" fill="none" stroke={shade} stroke-width="18" stroke-linecap="round" />
	<path data-part="tail1" d="M0 0C-20-2-34-16-36-42" fill="none" stroke={coat} stroke-width="14" stroke-linecap="round" />
</g>

<g data-part="body" transform={pose.body}>
	<clipPath id="{uid}-torso">
		<rect data-part="tube" x="-76" y="-108" width="138" height="62" rx="31" />
		<circle data-part="chest" cx="38" cy="-76" r="34" />
		<circle data-part="hip" cx="-50" cy="-74" r="33" />
	</clipPath>
	<g clip-path="url(#{uid}-torso)">
		<rect x="-90" y="-120" width="180" height="90" fill={coat} />
		<ellipse data-part="spot-back" cx="-4" cy="-99" rx="19" ry="19" fill={tan} />
		<circle data-part="spot-hip" cx="-60" cy="-84" r="16" fill={tan} />
		<rect x="-90" y="-56" width="180" height="24" fill={shade} />
		{#if dressed}
			<rect data-part="cloth" x={from} y="-130" width={96 - from} height="110" rx="14" fill={cloth} />
			<rect data-part="cloth-hem" x={from} y="-59" width={96 - from} height="30" fill={clothDark} />
			{#if rain}
				<rect data-part="cloth-band" x={from} y="-68" width={96 - from} height="7" fill={clothLight} />
				<rect data-part="cloth-flap" x="-18" y="-92" width="24" height="7" rx="3.5" fill={clothDark} />
				<g data-part="cloth-buttons" fill={clothLight}><circle cx="26" cy="-92" r="4" /><circle cx="26" cy="-76" r="4" /></g>
			{:else}
				<path data-part="cloth-stripes" d="M{from + 28} -130V-20M{from + 54} -130V-20" stroke={clothLight} stroke-width="8" />
				<rect data-part="cloth-edge" x={from} y="-130" width="11" height="110" fill={clothDark} />
			{/if}
		{/if}
	</g>
	<circle data-part="bib" cx="38" cy="-76" r="33" fill={dressed ? cloth : coat} stroke={dressed ? clothDark : shade} stroke-width="3" display="none" />
	<g data-part="freckles" fill={freckle}><circle cx="-30" cy="-52" r="2" /><circle cx="-18" cy="-55" r="1.6" /></g>
</g>

<!-- neck: a thick bar from the shoulders to the head, stretched to fit -->
<g data-part="neck" transform={pose.neck}>
	<line x2="50" stroke={coat} stroke-width="40" stroke-linecap="round" />
	{#if dressed}
		<line x2="16" stroke={cloth} stroke-width="44" stroke-linecap="round" />
		<line x1="16" x2="25" stroke={clothDark} stroke-width="44" />
	{/if}
</g>

{@render limb(2, coat, shade, 1, false)}
<!-- haunch over the top of the near hind leg -->
<g data-part="haunch" transform={pose.body}>
<g data-part="haunch-in">
	<circle cx="-50" cy="-73" r="27" fill={coat} />
	<circle cx="-60" cy="-84" r="15" fill={tan} />
	{#if dressed && rain}<path d="M-52 -101A28 28 0 0 1-23-73A28 28 0 0 1-52-45Z" fill={cloth} />{/if}
</g>
</g>
{@render limb(3, coat, shade, 1, true)}

<g data-part="head" transform={view === 'front' ? pose.headFront : pose.head}>
	<PoppyHead uid="{uid}-head" {t} {face} view={view === 'front' ? 'front' : 'quarter'} shades={outfit === 'sunglasses'} hat={rain} />
</g>
