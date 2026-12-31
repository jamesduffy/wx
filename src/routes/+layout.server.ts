import { config } from '#lib/server/config.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ cookies }) => ({
	units: cookies.get('units') === 'metric' ? ('metric' as const) : ('us' as const),
	// Only the time zone leaves the server; it formats times as the station sees them.
	timeZone: config.timeZone,
	siteUrl: config.siteUrl
});
