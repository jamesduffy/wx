/** Ignored by browsers over plain HTTP, so LAN access is unaffected. */
export const HSTS = 'max-age=31536000';

/** Headers for every response. The script policy is in vite.config.ts (SvelteKit `csp`). */
export function withSecurityHeaders(response: Response): Response {
	const { headers } = response;
	headers.set('strict-transport-security', HSTS);
	headers.set('x-content-type-options', 'nosniff');
	headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	headers.set('x-frame-options', 'DENY');
	// Appended: a second policy only tightens one the framework may already have set.
	headers.append('content-security-policy', "frame-ancestors 'none'");
	return response;
}
