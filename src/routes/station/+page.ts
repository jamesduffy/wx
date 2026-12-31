import type { StationInfo } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	let station: StationInfo | null = null;
	try {
		const res = await fetch('/api/station');
		if (res.ok) station = await res.json();
	} catch {
		// Shown as unavailable.
	}
	return { station };
};
