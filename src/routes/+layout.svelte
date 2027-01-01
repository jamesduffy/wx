<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import '../app.css';
	import Head from '#lib/pwa/Head.svelte';
	import { provideLive } from '#lib/ui/app-context.ts';
	import { Live } from '#lib/ui/live.svelte.ts';
	import { provideSettings, Settings } from '#lib/ui/settings.svelte.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const settings = provideSettings(untrack(() => new Settings(data.units, data.timeZone)));
	const live = provideLive(untrack(() => new Live(data.snapshot)));
	onMount(() => live.start());

	// Light and dark follow the sun at the station.
	const dark = $derived.by(() => {
		const sun = live.snapshot?.sunMoon;
		return sun ? live.now < sun.sunrise || live.now > sun.sunset : false;
	});
	$effect(() => {
		document.documentElement.dataset.theme = dark ? 'dark' : 'light';
	});

	// Icons are 24px outlines; the active destination gets the filled form.
	const links = [
		{ href: '/', label: 'Now', icon: 'M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0', rays: 'M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.5 1.5M17.6 17.6l1.5 1.5M19.1 4.9l-1.5 1.5M6.4 17.6l-1.5 1.5' },
		{ href: '/history', label: 'History', icon: 'M4 13h4v7H4zM10 4h4v16h-4zM16 9h4v11h-4z', rays: '' },
		{ href: '/station', label: 'Station', icon: 'M9.5 9a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M12 12.5L16 21H8z', rays: 'M6.3 14a7.5 7.5 0 0 1 0-10M17.7 4a7.5 7.5 0 0 1 0 10' }
	];
	// Detail views belong to "Now".
	const active = (href: string) =>
		href === '/' ? page.url.pathname === '/' || page.url.pathname.startsWith('/detail') : page.url.pathname.startsWith(href);
	const current = (href: string) => (page.url.pathname === href ? 'page' : active(href) ? 'true' : undefined);

	let scrollY = $state(0);
</script>

<Head />
<svelte:head>
	<meta name="theme-color" content={dark ? '#17264a' : '#bfdcf5'} />
</svelte:head>
<svelte:window bind:scrollY />

{#if page.url.pathname === '/embed'}
	<main>{@render children()}</main>
{:else}
<div class="root" data-theme={dark ? 'dark' : 'light'}>
	<header class={[scrollY > 4 && 'scrolled']}>
		<div class="bar">
			<a class="brand" href="/">Duffy WX</a>
			<nav class="top-nav" aria-label="Main">
				{#each links as l (l.href)}
					<a href={l.href} aria-current={current(l.href)}><span>{l.label}</span></a>
				{/each}
			</nav>
			<div class="units" role="group" aria-label="Units">
				<button type="button" aria-label="°F, US units" aria-pressed={settings.units === 'us'} onclick={() => settings.setUnits('us')}><span>°F</span></button>
				<button type="button" aria-label="°C, metric units" aria-pressed={settings.units === 'metric'} onclick={() => settings.setUnits('metric')}><span>°C</span></button>
			</div>
		</div>
	</header>

	{#if live.snapshot?.mock}
		<p class="sample" role="status">Sample data: not real station readings</p>
	{/if}

	<main>{@render children()}</main>

	<footer>
		<p>
			Weather from our <a href="https://tempest.earth/">WeatherFlow Tempest</a> station.
			{#if live.snapshot?.forecast}
				{#if live.snapshot.forecast.attribution}
					Forecast: {live.snapshot.forecast.attribution}
				{:else}
					Forecast powered by <a href="https://weatherflow.com/">Tempest / WeatherFlow</a>.
				{/if}
			{/if}
		</p>
		<p>
			Air quality: <a href="https://www2.purpleair.com/">PurpleAir</a> (EPA-corrected). Alerts:
			<a href="https://www.weather.gov/">National Weather Service</a>. Radar:
			<a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>. Map:
			<a href="https://openfreemap.org/">OpenFreeMap</a> © <a href="https://openmaptiles.org/">OpenMapTiles</a>, data from
			<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>.
		</p>
		<p>A backyard station, not an official source. Rely on official warnings for safety.</p>
	</footer>

	<nav class="bottom-nav" aria-label="Main">
		{#each links as l (l.href)}
			<a href={l.href} aria-current={current(l.href)}>
				<span class="indicator">
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
						<path class="shape" d={l.icon} />
						{#if l.rays}<path d={l.rays} />{/if}
					</svg>
				</span>
				<span class="label">{l.label}</span>
			</a>
		{/each}
	</nav>
</div>
{/if}

<style>
	.root { min-height: 100dvh; display: flex; flex-direction: column; color: var(--text); background: linear-gradient(var(--bg-top), var(--bg) 700px) var(--bg); padding-bottom: var(--bottom-bar-h); }

	/* Top app bar */
	header { position: sticky; top: 0; z-index: 20; flex: none; height: var(--top-bar-h); padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left); border-bottom: 1px solid transparent; transition: background-color 0.2s, border-color 0.2s; }
	header.scrolled { background: color-mix(in srgb, var(--chrome) 86%, transparent); border-bottom-color: var(--line); backdrop-filter: blur(18px) saturate(1.6); -webkit-backdrop-filter: blur(18px) saturate(1.6); }
	.bar { display: flex; align-items: center; gap: 16px; height: 100%; max-width: 1200px; margin: 0 auto; padding: 0 8px 0 16px; }
	.brand { display: flex; align-items: center; min-height: 48px; margin-right: auto; font-size: 1.25rem; font-weight: 700; letter-spacing: -0.01em; color: var(--text); text-decoration: none; white-space: nowrap; }
	.top-nav { display: none; gap: 4px; }
	.top-nav a { display: flex; align-items: center; min-height: 48px; text-decoration: none; color: var(--muted); font-size: 0.9rem; font-weight: 600; }
	.top-nav span { padding: 6px 16px; border-radius: 999px; }
	.top-nav a:hover span { background: var(--track); }
	.top-nav a[aria-current] span { background: var(--nav-indicator); color: var(--nav-on-indicator); }

	/* Units: a small segmented control with 48px targets */
	.units { display: flex; }
	.units button { display: flex; align-items: center; min-width: 48px; min-height: 48px; padding: 0; border: 0; border-radius: 0; background: none; }
	.units button span { display: flex; justify-content: center; align-items: center; width: 100%; height: 34px; border: 1px solid var(--line); background: var(--card); font-size: 0.85rem; font-weight: 600; }
	.units button:first-child span { border-radius: 999px 0 0 999px; }
	.units button:last-child span { border-radius: 0 999px 999px 0; border-left: 0; }
	.units button[aria-pressed='true'] { background: none; color: var(--text); }
	.units button[aria-pressed='true'] span { background: var(--nav-indicator); color: var(--nav-on-indicator); }

	/* Bottom navigation bar (Material 3 flexible bar: 64dp, 56x32 indicator, 24dp icons) */
	.bottom-nav { position: fixed; inset: auto 0 0; z-index: 20; display: flex; height: var(--bottom-bar-h); padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); background: var(--nav-surface); border-top: 1px solid var(--line); backdrop-filter: blur(18px) saturate(1.6); -webkit-backdrop-filter: blur(18px) saturate(1.6); }
	.bottom-nav a { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 48px; color: var(--muted); text-decoration: none; -webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
	.indicator { display: grid; place-items: center; width: 56px; height: 32px; border-radius: 999px; transition: background-color 0.2s; }
	.bottom-nav a:active .indicator { background: var(--track); }
	svg { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
	.label { font-size: 0.75rem; font-weight: 500; line-height: 1rem; }
	.bottom-nav a[aria-current] { color: var(--text); }
	.bottom-nav a[aria-current] .indicator { background: var(--nav-indicator); color: var(--nav-on-indicator); }
	.bottom-nav a[aria-current] .shape { fill: currentColor; }
	.bottom-nav a[aria-current] .label { font-weight: 700; }
	@media (min-width: 600px) {
		.top-nav { display: flex; }
		.bottom-nav { display: none; }
		footer { padding-bottom: calc(24px + env(safe-area-inset-bottom)); }
	}

	.sample { margin: 0 12px 8px; padding: 6px 12px; border-radius: 10px; background: #ffd666; color: #2b1d00; font-size: 0.85rem; font-weight: 600; text-align: center; }
	main { flex: 1; padding: 0 env(safe-area-inset-right) 0 env(safe-area-inset-left); }
	footer { max-width: 760px; margin: 0 auto; padding: 16px 16px 24px; font-size: 0.75rem; color: var(--muted); text-align: center; }
</style>
