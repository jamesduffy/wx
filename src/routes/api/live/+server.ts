import { liveResponse } from '#lib/server/sse.ts';

export const GET = ({ request, getClientAddress }) => {
	let address: string | null = null;
	try {
		address = getClientAddress();
	} catch {
		// The configured proxy header is absent (direct access): only the global cap applies.
	}
	return liveResponse(request.signal, address);
};
