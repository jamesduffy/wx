/** Framing and sniffing protections only; no script policy, which would interfere with the map. */
export function withSecurityHeaders(response: Response): Response {
	const { headers } = response;
	headers.set('x-content-type-options', 'nosniff');
	headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	headers.set('x-frame-options', 'DENY');
	// Appended: a second policy only tightens one the framework may already have set.
	headers.append('content-security-policy', "frame-ancestors 'none'");
	return response;
}
