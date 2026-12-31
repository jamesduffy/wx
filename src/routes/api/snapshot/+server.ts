import { json } from '@sveltejs/kit';
import { getSnapshot } from '#lib/server/collector.ts';

export const GET = () => json(getSnapshot(), { headers: { 'cache-control': 'no-store' } });
