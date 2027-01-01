<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>Not found · Poppy WX</title></svelte:head>

<div class="page">
	<div class="card">
		<h1>{page.status === 404 ? 'That trail goes nowhere' : 'Something went wrong'}</h1>
		<p class="muted">{page.error?.message}</p>
		<a href="/">Back to the weather</a>
	</div>
</div>
