<script lang="ts">
	import type { Metric, Range } from '#lib/types.ts';
	import { fmtDate, fmtDateTime, metricFormat, metricInfo } from '#lib/ui/format.ts';
	import HistoryChart from '#lib/ui/HistoryChart.svelte';
	import RangePicker from '#lib/ui/RangePicker.svelte';
	import { useSettings } from '#lib/ui/settings.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const settings = useSettings();
	let metric = $state<Metric>('airTemp');
	let range = $state<Range>('30d');

	const metrics = Object.keys(metricInfo) as Metric[];
	const groups = $derived(
		data.records ? [{ title: 'All-time records', list: data.records.allTime }, { title: 'This year', list: data.records.thisYear }] : []
	);
</script>

<svelte:head><title>History and records · Duffy WX</title></svelte:head>

<div class="page">
	<div>
		<h1>History and records</h1>
		{#if data.records?.since}<p class="muted">Observations since {fmtDate(data.records.since, settings.timeZone)}.</p>{/if}
	</div>

	<section class="card">
		<div class="pick">
			<label>Reading <select bind:value={metric}>
				{#each metrics as m (m)}<option value={m}>{metricInfo[m].label}</option>{/each}
			</select></label>
			<RangePicker bind:range />
		</div>
		<HistoryChart {metric} {range} />
	</section>

	{#each groups as g (g.title)}
		<section class="card">
			<h2>{g.title}</h2>
			{#if g.list.length}
				<ul>
					{#each g.list as r (r.key)}
						<li>
							<span>{r.label}<small class="muted">{fmtDateTime(r.time, settings.timeZone)}</small></span>
							<strong>{metricFormat(r.value, r.metric, settings.units)}</strong>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="muted">No records yet.</p>
			{/if}
		</section>
	{:else}
		<section class="card muted">Records are unavailable right now.</section>
	{/each}
</div>

<style>
	.pick { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
	select { min-height: 36px; border-radius: 10px; background: var(--card-solid); color: var(--text); border: 1px solid var(--line); }
	ul { list-style: none; margin: 0; padding: 0; }
	li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px 0; border-top: 1px solid var(--line); }
	li:first-child { border-top: 0; }
	small { display: block; }
	strong { font-size: 1.15rem; white-space: nowrap; }
</style>
