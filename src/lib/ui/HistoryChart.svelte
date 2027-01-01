<script lang="ts">
	import { untrack } from 'svelte';
	import type { History, Metric, Range } from '../types';
	import { useLive } from './app-context';
	import { niceScale, timeDomain, timeTickLabel, timeTicks } from './chart';
	import { fmtDate, fmtDateTime, metricFormat, metricInfo, metricUnit, metricValue, num } from './format';
	import { useSettings } from './settings.svelte';

	let { metric, range }: { metric: Metric; range: Range } = $props();
	const settings = useSettings();
	const live = useLive();

	let data = $state.raw<History | null>(null);
	let fetchedAt = $state(0);
	let failed = $state(false);
	let hover = $state<number | null>(null);
	let width = $state(600);
	let loaded = '';

	$effect(() => {
		const url = `/api/history?metric=${metric}&range=${range}`;
		live.epoch; // Refetch on returning to the page, keeping the old line meanwhile.
		const abort = new AbortController();
		untrack(() => {
			if (url !== loaded) {
				data = null;
				hover = null;
			}
			failed = false;
		});
		fetch(url, { signal: abort.signal, cache: 'no-cache' })
			.then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
			.then((h: History) => {
				data = h;
				loaded = url;
				fetchedAt = Date.now();
			})
			.catch(() => {
				if (!abort.signal.aborted && untrack(() => !data)) failed = true;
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
	// Only temperatures can go below zero.
	const signed = $derived(info.kind === 'temp');
	const scale = $derived(
		niceScale(
			!stats ? 0 : info.bars ? 0 : conv(stats.min),
			!stats ? 1 : conv(stats.max),
			signed ? -Infinity : 0,
			metric === 'humidity' ? 100 : Infinity
		)
	);
	const xDomain = $derived(
		points.length
			? timeDomain(data!.range, points[0].time, points.at(-1)!.time + (info.bars ? data!.bucketMs : 0), fetchedAt)
			: [0, 1]
	);
	const t0 = $derived(xDomain[0]);
	const t1 = $derived(xDomain[1]);
	const x = (t: number) => L + ((t - t0) / (t1 - t0 || 1)) * (width - L - R);
	const toY = (v: number) => T + (1 - (v - scale.lo) / (scale.hi - scale.lo || 1)) * (H - T - B);
	const y = (v: number) => toY(conv(v));
	// Break the line across gaps in the record.
	const gapBefore = (i: number) => i === 0 || points[i].time - points[i - 1].time > (data?.bucketMs ?? Infinity) * 2.5;
	const line = (key: 'min' | 'avg' | 'max') =>
		points.map((p, i) => `${gapBefore(i) ? 'M' : 'L'}${x(p.time).toFixed(1)} ${y(p[key]).toFixed(1)}`).join('');
	// A point with no neighbours would draw no line at all.
	const lone = $derived(points.filter((_, i) => gapBefore(i) && (i === points.length - 1 || gapBefore(i + 1))));
	const band = $derived(
		points.length
			? `M${points.map((p) => `${x(p.time).toFixed(1)} ${y(p.max).toFixed(1)}`).join('L')}L${[...points].reverse().map((p) => `${x(p.time).toFixed(1)} ${y(p.min).toFixed(1)}`).join('L')}Z`
			: ''
	);
	const barW = $derived(Math.max(2, ((data?.bucketMs ?? 0) / (t1 - t0 || 1)) * (width - L - R) - 1));
	const xTicks = $derived(timeTicks(t0, t1, width < 480 ? 4 : 6));

	function move(e: PointerEvent) {
		const px = e.clientX - (e.currentTarget as SVGElement).getBoundingClientRect().left;
		let best = 0;
		points.forEach((p, i) => {
			if (Math.abs(x(p.time) - px) < Math.abs(x(points[best].time) - px)) best = i;
		});
		hover = best;
	}
	// A finger leaving the screen keeps the value up; only a mouse clears it.
	const leave = (e: PointerEvent) => {
		if (e.pointerType === 'mouse') hover = null;
	};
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
				<span class="muted">{info.label}{unit && unit !== 'strikes' && unit !== 'AQI' ? ` (${unit})` : ''}{info.bars ? ', total per interval' : ', average with min–max band'}</span>
			{/if}
		</figcaption>
		<svg {width} height={H} role="img" aria-label="{info.label} over {range}: low {metricFormat(stats.min, metric, settings.units)}, high {metricFormat(stats.max, metric, settings.units)}" onpointermove={move} onpointerdown={move} onpointerleave={leave}>
			{#each scale.ticks as v (v)}
				<line class="grid" x1={L} x2={width - R} y1={toY(v)} y2={toY(v)} />
				<text x={L - 6} y={toY(v) + 4} text-anchor="end">{num(v, scale.digits)}</text>
			{/each}
			{#if info.bars}
				{#each points as p (p.time)}
					<rect x={x(p.time)} y={y(p.avg)} width={barW} height={Math.max(0, H - B - y(p.avg))} />
				{/each}
			{:else}
				<path class="band" d={band} />
				<path class="line" d={line('avg')} />
				{#each lone as p (p.time)}<circle class="dot" cx={x(p.time)} cy={y(p.avg)} r="4" />{/each}
			{/if}
			{#if shown}<line class="cursor" x1={x(shown.time)} x2={x(shown.time)} y1={T} y2={H - B} />{/if}
			{#each xTicks as t, i (i)}
				<text x={x(t)} y={H - 6} text-anchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}>{timeTickLabel(t, t1 - t0, settings.timeZone)}</text>
			{/each}
		</svg>
		<dl>
			{#if info.bars}
				<div><dt>Total</dt><dd>{metricFormat(stats.total, metric, settings.units)}</dd></div>
				<div><dt>Max per interval</dt><dd>{metricFormat(stats.max, metric, settings.units)}</dd></div>
			{:else}
				<div><dt>Min</dt><dd>{metricFormat(stats.min, metric, settings.units)}</dd></div>
				<div><dt>Average</dt><dd>{metricFormat(stats.avg, metric, settings.units)}</dd></div>
				<div><dt>Max</dt><dd>{metricFormat(stats.max, metric, settings.units)}</dd></div>
			{/if}
		</dl>
	{/if}
</figure>

<style>
	figure { margin: 0; min-width: 0; }
	figcaption { font-size: 0.85rem; min-height: 1.4rem; }
	svg { display: block; touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
	text { font-size: 11px; fill: var(--muted); }
	.grid { stroke: var(--line); }
	.cursor { stroke: var(--text); stroke-dasharray: 2 3; }
	.band { fill: var(--accent); opacity: 0.18; }
	.line { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
	rect, .dot { fill: var(--accent); }
	.state { height: 200px; display: grid; place-content: center; color: var(--muted); }
	dl { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 8px 0 0; }
	dt { font-size: 0.75rem; color: var(--muted); }
	dd { margin: 0; font-weight: 600; }
</style>
