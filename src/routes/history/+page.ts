import type { Records } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	let records: Records | null = null;
	try {
		const res = await fetch('/api/records');
		if (res.ok) records = await res.json();
	} catch {
		// Shown as unavailable.
	}
	return { records };
};
