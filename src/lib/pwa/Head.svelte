<script lang="ts">
	import { version } from '$app/env';
	import { page } from '$app/state';

	let { siteUrl }: { siteUrl?: string } = $props();
	// SITE_URL reaches the page through the root layout's data
	const base = $derived((siteUrl ?? page.data.siteUrl ?? 'https://wx.duffy.xyz').replace(/\/+$/, ''));
	// A CDN may keep static files for a year whatever we say, so their addresses change instead:
	// icons with each build, the share card every ten minutes.
	const cardVersion = $derived(Math.floor((page.data.snapshot?.generatedAt ?? 0) / 600_000));
	const description = "Live conditions, forecast and history from our backyard weather station.";
</script>

<svelte:head>
	<link rel="manifest" href="/manifest.webmanifest?v={version}" />
	<link rel="icon" href="/favicon.ico?v={version}" sizes="48x48" />
	<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png?v={version}" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png?v={version}" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="application-name" content="Duffy WX" />
	<meta name="apple-mobile-web-app-title" content="Duffy WX" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="default" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Duffy WX" />
	<meta property="og:title" content="Duffy WX" />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={base} />
	<meta property="og:image" content="{base}/og.png?v={cardVersion}" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>
