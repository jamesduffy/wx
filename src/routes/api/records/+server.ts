import { error, json } from '@sveltejs/kit';
import { getStore } from '#lib/server/collector.ts';

export const GET = () => {
	const store = getStore();
	if (!store) error(503, 'Starting up');
	return json(store.records(), { headers: { 'cache-control': 'public, max-age=300' } });
};
