<script lang="ts">
	import { page } from '$app/state';

	let { siteUrl }: { siteUrl?: string } = $props();
	// SITE_URL reaches the page through the root layout's data
	const base = $derived((siteUrl ?? page.data.siteUrl ?? 'https://wx.duffy.xyz').replace(/\/+$/, ''));
	const description = "Live conditions, forecast and history from our backyard weather station.";
</script>

<svelte:head>
	<link rel="manifest" href="/manifest.webmanifest" />
	<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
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
	<meta property="og:image" content="{base}/og.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>
