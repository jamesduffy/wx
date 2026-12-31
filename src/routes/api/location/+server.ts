import { error, json } from '@sveltejs/kit';
import { getPublicLocation } from '#lib/server/collector.ts';

export const GET = () => {
	const location = getPublicLocation();
	if (!location) error(503, 'Location not available yet');
	const { lat, lon, radiusM } = location;
	return json({ lat, lon, radiusM }, { headers: { 'cache-control': 'public, max-age=3600' } });
};
