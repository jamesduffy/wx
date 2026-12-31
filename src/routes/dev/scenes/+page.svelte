<script lang="ts">
	import Scene from '#lib/scene/Scene.svelte';
	import type { Condition, DayPart, Mood, Outfit, SceneState } from '../../../lib/types';

	const base: SceneState = {
		dayPart: 'day', condition: 'clear', windSpeed: 2, windDir: 270,
		moonPhase: 0.3, setting: 'lawn', pose: 'grass-flop', outfit: 'none', mood: 'nice'
	};
	const poses = [
		{ pose: 'grass-flop', setting: 'lawn' },
		{ pose: 'trail', setting: 'trail' },
		{ pose: 'tiny-chair', setting: 'window' },
		{ pose: 'asleep', setting: 'window' }
	] as const;
	const outfits: Outfit[] = ['none', 'sweater', 'sunglasses', 'raincoat'];
	const conditions: Condition[] = ['clear', 'partly-cloudy', 'cloudy', 'fog', 'drizzle', 'rain', 'storm', 'snow', 'haze'];
	const dayParts: DayPart[] = ['dawn', 'day', 'golden', 'dusk', 'night'];

	const moods: [Mood, Partial<SceneState>][] = [
		['nice', {}],
		['breezy', { setting: 'trail', pose: 'trail' }],
		['cool', { setting: 'trail', pose: 'trail', condition: 'partly-cloudy' }],
		['hot', { outfit: 'sunglasses' }],
		['cold', { setting: 'trail', pose: 'trail', outfit: 'sweater' }],
		['snow', { pose: 'trail', outfit: 'sweater', condition: 'snow' }],
		['fog', { setting: 'trail', pose: 'trail', condition: 'fog' }],
		['rain', { pose: 'trail', outfit: 'raincoat', condition: 'rain' }],
		['storm', { setting: 'window', pose: 'tiny-chair', condition: 'storm' }],
		['rainy-night', { setting: 'window', pose: 'tiny-chair', condition: 'rain', dayPart: 'night' }],
		['poor-air', { setting: 'window', pose: 'tiny-chair', condition: 'haze' }],
		['alert', { setting: 'window', pose: 'tiny-chair', condition: 'cloudy' }],
		['night', { setting: 'window', pose: 'asleep', dayPart: 'night' }]
	];

	const groups: { title: string; items: [string, Partial<SceneState>][] }[] = [
		{ title: 'Moods', items: moods.map(([mood, over]): [string, Partial<SceneState>] => [mood, { ...over, mood }]) },
		{ title: 'Poses and outfits', items: poses.flatMap((p) => outfits.map((outfit): [string, Partial<SceneState>] => [`${p.pose} / ${outfit}`, { ...p, outfit }])) },
		...poses.slice(0, 3).map((p) => ({ title: `Weather, ${p.setting}`, items: conditions.map((condition): [string, Partial<SceneState>] => [condition, { ...p, condition }]) })),
		...(['clear', 'cloudy'] as const).map((condition) => ({ title: `Time of day, ${condition}`, items: dayParts.map((dayPart): [string, Partial<SceneState>] => [dayPart, { dayPart, condition }]) })),
		{ title: 'Moon phases', items: [0.03, 0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88].map((moonPhase): [string, Partial<SceneState>] => [String(moonPhase), { moonPhase, dayPart: 'night' }]) }
	];

	let wind = $state(2);
	let dir = $state(270);
	let ratio = $state('390 / 520');
	let moment = $state<{ kind: 'strike' | 'rain' | 'gust'; at: number }>();
</script>

<svelte:head><title>Scene preview</title><meta name="robots" content="noindex" /></svelte:head>

<header>
	<label>Wind {wind} m/s <input type="range" min="0" max="18" bind:value={wind} /></label>
	<label>From {dir}&deg; <input type="range" min="0" max="359" bind:value={dir} /></label>
	<label>Crop
		<select bind:value={ratio}>
			<option value="4 / 5">4:5 share card</option>
			<option value="390 / 520">phone</option>
			<option value="1 / 1">square</option>
			<option value="12 / 5">desktop banner</option>
		</select>
	</label>
	{#each ['strike', 'rain', 'gust'] as const as kind}
		<button onclick={() => (moment = { kind, at: Date.now() })}>{kind}</button>
	{/each}
</header>

{#each groups as group}
	<h2>{group.title}</h2>
	<div class="grid">
		{#each group.items as [name, over]}
			<figure>
				<div style="aspect-ratio: {ratio}">
					<Scene scene={{ ...base, windSpeed: wind, windDir: dir, ...over }} {moment} />
				</div>
				<figcaption>{name}</figcaption>
			</figure>
		{/each}
	</div>
{/each}

<style>
	header { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 1rem; padding: 0.75rem; background: #111; color: #fff; font: 14px system-ui; }
	h2 { font: 600 18px system-ui; margin: 1.5rem 0.75rem 0.5rem; }
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 0.75rem; padding: 0 0.75rem; }
	figure { margin: 0; font: 13px system-ui; }
	figure div { overflow: hidden; border-radius: 14px; }
</style>
