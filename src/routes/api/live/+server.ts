import { liveResponse } from '#lib/server/sse.ts';

export const GET = ({ request, getClientAddress, platform }) => {
	let address: string | null = null;
	try {
		address = getClientAddress();
	} catch {
		// The configured proxy header is absent (direct access): use the connection's own address.
		address = platform?.req?.socket.remoteAddress ?? null;
	}
	return liveResponse(request.signal, address);
};
