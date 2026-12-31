import type { AirQuality } from '../types';
import { airReading } from './aqi';
import { getJson } from './http';

export function parseSensor(body: unknown, now = Date.now()): AirQuality | null {
	const s = (body as { sensor?: Record<string, unknown> })?.sensor;
	const cf1 = s?.['pm2.5_cf_1'];
	const rh = s?.humidity;
	const seen = s?.last_seen;
	if (typeof cf1 !== 'number' || typeof rh !== 'number') return null;
	const time = typeof seen === 'number' ? seen * 1000 : now;
	return now - time > 3_600_000 ? null : airReading(time, cf1, rh);
}

export async function fetchAir(key: string, sensor: number): Promise<AirQuality | null> {
	const body = await getJson(
		'purpleair',
		`https://api.purpleair.com/v1/sensors/${Math.trunc(sensor)}?fields=pm2.5_cf_1,humidity,last_seen`,
		{ 'X-API-Key': key }
	);
	return parseSensor(body);
}
