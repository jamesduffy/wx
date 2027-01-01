<script lang="ts">
	import { onMount } from 'svelte';
	import { clearInstallable, isIos, isStandalone, onInstallable, type InstallEvent } from './platform';

	const DISMISSED = 'wx-install-dismissed';
	let prompt = $state.raw<InstallEvent | null>(null);
	let ios = $state(false);
	let hidden = $state(true);

	onMount(() => {
		hidden = isStandalone() || localStorage.getItem(DISMISSED) === '1';
		ios = isIos();
		return onInstallable((e) => (prompt = e));
	});

	async function install() {
		await prompt?.prompt();
		clearInstallable();
	}

	function dismiss() {
		localStorage.setItem(DISMISSED, '1');
		hidden = true;
	}
</script>

{#if !hidden && (prompt || ios)}
	<aside class="install" aria-label="Install this app">
		<img src="/icons/icon-192.png" alt="" width="40" height="40" />
		{#if prompt}
			<p>Keep Poppy WX one tap away.</p>
			<button class="primary" onclick={install}>Install</button>
		{:else}
			<p>Add to your Home Screen: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>
		{/if}
		<button class="close" onclick={dismiss} aria-label="Dismiss">✕</button>
	</aside>
{/if}

<style>
	.install {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.6rem 0.75rem;
		border-radius: 1rem;
		background: color-mix(in srgb, currentColor 8%, transparent);
		line-height: 1.35;
		font-size: 0.9rem;
	}
	img {
		border-radius: 0.6rem;
		flex: none;
	}
	p {
		flex: 1;
		margin: 0;
	}
	button {
		font: inherit;
		color: inherit;
		border: 0;
		background: none;
		cursor: pointer;
		min-height: 44px;
		min-width: 44px;
		border-radius: 0.6rem;
	}
	.primary {
		background: var(--accent, #1f66d1);
		color: #fff;
		font-weight: 600;
		padding: 0 1rem;
	}
</style>
