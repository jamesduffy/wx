import { json } from '@sveltejs/kit';
import { getStationInfo, getStore } from '#lib/server/collector.ts';
import { config } from '#lib/server/config.ts';

// 503 only while the app itself is not ready: restarting won't fix an offline station.
export const GET = () => {
	const ready = !!getStore();
	const { online, lastObservation } = getStationInfo();
	return json(
		{ ok: ready, stationOnline: online, lastObservation, mock: config.mock },
		{ status: ready ? 200 : 503, headers: { 'cache-control': 'no-store' } }
	);
};
