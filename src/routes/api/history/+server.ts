import { error, json } from '@sveltejs/kit';
import { getStore } from '#lib/server/collector.ts';
import type { Metric, Range } from '#lib/types.ts';

const METRICS: Metric[] = [
	'airTemp', 'feelsLike', 'humidity', 'dewPoint', 'pressure', 'windAvg', 'windGust', 'rain', 'uv',
	'solarRadiation', 'strikes', 'aqi'
];
const RANGES: Range[] = ['24h', '7d', '30d', '1y', 'all'];

export const GET = ({ url }) => {
	const metric = url.searchParams.get('metric') as Metric;
	const range = url.searchParams.get('range') as Range;
	if (!METRICS.includes(metric) || !RANGES.includes(range)) error(400, 'Unknown metric or range');
	const store = getStore();
	if (!store) error(503, 'Starting up');
	return json(store.history(metric, range), {
		headers: { 'cache-control': `public, max-age=${range === '24h' ? 60 : 300}` }
	});
};
