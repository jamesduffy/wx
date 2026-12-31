import { error, type RequestEvent } from '@sveltejs/kit';
import { clientKey, createLimiter } from './ratelimit';

const allow = createLimiter(20, 10 * 60_000);
const MAX_BODY = 4096;

/** Rate limits, then reads a small JSON body. Requiring JSON also blocks cross-site form posts. */
export async function readJson(event: RequestEvent): Promise<unknown> {
	if (!allow(clientKey(event))) error(429, 'Too many requests');
	if (!event.request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Expected JSON');
	if (Number(event.request.headers.get('content-length') ?? 0) > MAX_BODY) error(413, 'Too large');
	const text = await event.request.text();
	if (text.length > MAX_BODY) error(413, 'Too large');
	try {
		return JSON.parse(text);
	} catch {
		error(400, 'Invalid JSON');
	}
}
