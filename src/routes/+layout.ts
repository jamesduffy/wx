import type { Snapshot } from '#lib/types.ts';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ data, fetch }) => {
	let snapshot: Snapshot | null = null;
	try {
		const res = await fetch('/api/snapshot');
		if (res.ok) snapshot = await res.json();
	} catch {
		// The page renders an offline state and the client retries.
	}
	return { ...data, snapshot };
};
