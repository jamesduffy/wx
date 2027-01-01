/** Ignored by browsers over plain HTTP, so LAN access is unaffected. */
export const HSTS = 'max-age=31536000';

/**
 * Sites allowed to show this one in a frame, from FRAME_ANCESTORS: addresses separated by spaces
 * or commas. Only the http(s) origin of each is kept, so the value cannot add other policy.
 */
export function frameAncestors(value = process.env.FRAME_ANCESTORS ?? ''): string[] {
	return value.split(/[\s,]+/).flatMap((entry) => {
		const url = URL.parse(entry);
		const usable = url && /^https?:$/.test(url.protocol) && /^[\w.-]+$|^\[[\da-f:.]+\]$/i.test(url.hostname);
		return usable ? [url.origin] : [];
	});
}

/** Headers for every response. The script policy is in vite.config.ts (SvelteKit `csp`). */
export function withSecurityHeaders(response: Response, allowed = frameAncestors()): Response {
	const { headers } = response;
	headers.set('strict-transport-security', HSTS);
	headers.set('x-content-type-options', 'nosniff');
	headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	// X-Frame-Options cannot name other sites, so it is sent only when nobody else may frame this one.
	if (!allowed.length) headers.set('x-frame-options', 'DENY');
	// Appended: a second policy only tightens one the framework may already have set.
	const ancestors = allowed.length ? ["'self'", ...allowed].join(' ') : "'none'";
	headers.append('content-security-policy', `frame-ancestors ${ancestors}`);
	return response;
}
