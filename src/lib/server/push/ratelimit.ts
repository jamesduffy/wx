import type { RequestEvent } from '@sveltejs/kit';
import { isIPv6 } from 'node:net';

export function createLimiter(limit: number, windowMs: number) {
	const hits = new Map<string, { count: number; reset: number }>();
	return (key: string, now = Date.now()): boolean => {
		if (hits.size > 5000) {
			for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
			if (hits.size > 5000) hits.clear();
		}
		const entry = hits.get(key);
		if (!entry || entry.reset <= now) {
			hits.set(key, { count: 1, reset: now + windowMs });
			return true;
		}
		return ++entry.count <= limit;
	};
}

/** One IPv6 customer usually holds a whole /64, so that is the unit to limit. */
export function addressKey(address: string): string {
	const bare = address.split('%')[0].toLowerCase();
	if (!isIPv6(bare)) return bare;
	const mapped = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
	if (mapped) return mapped[1];
	const [head, tail] = bare.split('::');
	const groups = head ? head.split(':') : [];
	if (tail !== undefined) {
		const rest = tail ? tail.split(':') : [];
		// a trailing dotted quad stands for two groups
		const width = rest.length + (rest.at(-1)?.includes('.') ? 1 : 0);
		groups.push(...Array<string>(8 - groups.length - width).fill('0'), ...rest);
	}
	return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

/**
 * Forwarding headers are only believed when adapter-node is told to (ADDRESS_HEADER),
 * which getClientAddress already implements. Reading them here would let anyone pick their key.
 */
export function clientKey(event: Pick<RequestEvent, 'getClientAddress'>): string {
	try {
		return addressKey(event.getClientAddress());
	} catch {
		return 'unknown';
	}
}
