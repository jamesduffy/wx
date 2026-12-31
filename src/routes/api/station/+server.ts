import { json } from '@sveltejs/kit';
import { getStationInfo } from '#lib/server/collector.ts';

export const GET = () => json(getStationInfo(), { headers: { 'cache-control': 'no-store' } });
