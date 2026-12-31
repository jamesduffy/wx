<script lang="ts">
	import type { History, Metric, Range } from '../types';
	import { fmtDate, fmtDateTime, metricFormat, metricInfo, metricUnit, metricValue, num } from './format';
	import { useSettings } from './settings.svelte';

	let { metric, range }: { metric: Metric; range: Range } = $props();
	const settings = useSettings();

	let data = $state.raw<History | null>(null);
	let failed = $state(false);
	let hover = $state<number | null>(null);
	let width = $state(600);

	$effect(() => {
		const url = `/api/history?metric=${metric}&range=${range}`;
		const abort = new AbortController();
		data = null;
		failed = false;
		hover = null;
		fetch(url, { signal: abort.signal })
			.then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
			.then((h: History) => (data = h))
			.catch(() => {
				if (!abort.signal.aborted) failed = true;
			});
		return () => abort.abort();
	});

	const H = 200, L = 44, R = 8, T = 10, B = 22;
	const info = $derived(metricInfo[metric]);
	const unit = $derived(metricUnit(metric, settings.units));
	const points = $derived(data?.points ?? []);
	const conv = (v: number) => metricValue(v, metric, settings.units);
	const stats = $derived.by(() => {
		if (!points.length) return null;
		const total = points.reduce((s, p) => s + p.avg, 0);
		return info.bars
			? { min: Math.min(...points.map((p) => p.avg)), avg: total / points.length, max: Math.max(...points.map((p) => p.avg)), total }
			: { min: Math.min(...points.map((p) => p.min)), avg: total / points.length, max: Math.max(...points.map((p) => p.max)), total };
	});
	const domain = $derived.by(() => {
		if (!stats) return [0, 1];
		let lo = info.bars ? 0 : conv(stats.min);
		let hi = conv(stats.max);
		if (hi - lo < 1e-6) hi = lo + 1;
		if (!info.bars) {
			const pad = (hi - lo) * 0.08;
			lo -= pad;
			hi += pad;
		}
		return [lo, hi];
	});
	const t0 = $derived(points[0]?.time ?? 0);
	const t1 = $derived((points.at(-1)?.time ?? 1) + (info.bars ? (data?.bucketMs ?? 0) : 0));
	const x = (t: number) => L + ((t - t0) / (t1 - t0 || 1)) * (width - L - R);
	const y = (v: number) => T + (1 - (conv(v) - domain[0]) / (domain[1] - domain[0])) * (H - T - B);
	const line = (key: 'min' | 'avg' | 'max') =>
		points
			.map((p, i) => {
				// Break the line across gaps in the record.
				const gap = i === 0 || p.time - points[i - 1].time > (data?.bucketMs ?? Infinity) * 2.5;
				return `${gap ? 'M' : 'L'}${x(p.time).toFixed(1)} ${y(p[key]).toFixed(1)}`;
			})
			.join('');
	const band = $derived(
		points.length
			? `M${points.map((p) => `${x(p.time).toFixed(1)} ${y(p.max).toFixed(1)}`).join('L')}L${[...points].reverse().map((p) => `${x(p.time).toFixed(1)} ${y(p.min).toFixed(1)}`).join('L')}Z`
			: ''
	);
	const barW = $derived(Math.max(1, ((data?.bucketMs ?? 0) / (t1 - t0 || 1)) * (width - L - R) - 1));
	const ticks = $derived([0, 0.5, 1].map((f) => domain[0] + f * (domain[1] - domain[0])));
	const tickDigits = $derived(domain[1] - domain[0] < 3 ? 2 : 0);
	// Ticks sit at the bottom, middle and top of the plot.
	const tickY = (i: number) => T + (1 - i / 2) * (H - T - B);
	const axisTime = (t: number) => (range === '24h' ? fmtDateTime(t, settings.timeZone) : fmtDate(t, settings.timeZone));

	function move(e: PointerEvent) {
		const px = e.clientX - (e.currentTarget as SVGElement).getBoundingClientRect().left;
		let best = 0;
		points.forEach((p, i) => {
			if (Math.abs(x(p.time) - px) < Math.abs(x(points[best].time) - px)) best = i;
		});
		hover = best;
	}
	const shown = $derived(hover === null ? null : points[hover]);
</script>

<figure bind:clientWidth={width}>
	{#if failed}
		<p class="state">History isn't available right now.</p>
	{:else if !data}
		<p class="state">Loading…</p>
	{:else if !stats}
		<p class="state">No observations recorded for this period yet.</p>
	{:else}
		<figcaption>
			{#if shown}
				{fmtDateTime(shown.time, settings.timeZone)}:
				<strong>{metricFormat(shown.avg, metric, settings.units)}</strong>
				{#if !info.bars}<span class="muted">({metricFormat(shown.min, metric, settings.units)} to {metricFormat(shown.max, metric, settings.units)})</span>{/if}
			{:else}
				<span class="muted">{info.label}{unit ? ` (${unit})` : ''}{info.bars ? ', total per interval' : ', average with min–max band'}</span>
			{/if}
		</figcaption>
		<svg {width} height={H} role="img" aria-label="{info.label} over {range}: low {metricFormat(stats.min, metric, settings.units)}, high {metricFormat(stats.max, metric, settings.units)}" onpointermove={move} onpointerdown={move} onpointerleave={() => (hover = null)}>
			{#each ticks as v, i (v)}
				<line class="grid" x1={L} x2={width - R} y1={tickY(i)} y2={tickY(i)} />
				<text x={L - 6} y={tickY(i) + 4} text-anchor="end">{num(v, tickDigits)}</text>
			{/each}
			{#if info.bars}
				{#each points as p (p.time)}
					<rect x={x(p.time)} y={y(p.avg)} width={barW} height={Math.max(0, H - B - y(p.avg))} />
				{/each}
			{:else}
				<path class="band" d={band} />
				<path class="line" d={line('avg')} />
			{/if}
			{#if shown}<line class="cursor" x1={x(shown.time)} x2={x(shown.time)} y1={T} y2={H - B} />{/if}
			<text x={L} y={H - 6}>{axisTime(t0)}</text>
			<text x={width - R} y={H - 6} text-anchor="end">{axisTime(points.at(-1)!.time)}</text>
		</svg>
		<dl>
			<div><dt>Min</dt><dd>{metricFormat(stats.min, metric, settings.units)}</dd></div>
			<div><dt>Average</dt><dd>{metricFormat(stats.avg, metric, settings.units)}</dd></div>
			<div><dt>Max</dt><dd>{metricFormat(stats.max, metric, settings.units)}</dd></div>
			{#if info.bars}<div><dt>Total</dt><dd>{metricFormat(stats.total, metric, settings.units)}</dd></div>{/if}
		</dl>
	{/if}
</figure>

<style>
	figure { margin: 0; min-width: 0; }
	figcaption { font-size: 0.85rem; min-height: 1.4rem; }
	svg { display: block; touch-action: pan-y; }
	text { font-size: 11px; fill: var(--muted); }
	.grid { stroke: var(--line); }
	.cursor { stroke: var(--text); stroke-dasharray: 2 3; }
	.band { fill: var(--accent); opacity: 0.18; }
	.line { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
	rect { fill: var(--accent); }
	.state { height: 200px; display: grid; place-content: center; color: var(--muted); }
	dl { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 8px 0 0; }
	dt { font-size: 0.75rem; color: var(--muted); }
	dd { margin: 0; font-weight: 600; }
</style>
