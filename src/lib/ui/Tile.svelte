<script lang="ts">
	import type { Snippet } from 'svelte';
	let { title, href, children }: { title: string; href: string; children: Snippet } = $props();
</script>

<a class="card" {href}>
	<h2>{title} <span aria-hidden="true">›</span></h2>
	{@render children()}
</a>

<style>
	a { display: flex; flex-direction: column; gap: 4px; color: var(--text); text-decoration: none; }
	a:hover { background: var(--card-solid); }
</style>
