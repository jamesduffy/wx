import type { LiveEvents } from '../types';
import { bus } from './bus';

const EVENTS = ['current', 'rapidWind', 'rainStart', 'strike', 'air', 'alerts', 'forecast'] as const satisfies readonly (keyof LiveEvents)[];
const MAX_CLIENTS = 500;
const MAX_PER_ADDRESS = 8;
let clients = 0;
const perAddress = new Map<string, number>();

/** A text/event-stream of everything on the bus, cleaned up when the client goes away. */
export function liveResponse(signal: AbortSignal, address: string | null = null, heartbeatMs = 20_000): Response {
	if (clients >= MAX_CLIENTS) return new Response('busy', { status: 503, headers: { 'retry-after': '30' } });
	if (address && (perAddress.get(address) ?? 0) >= MAX_PER_ADDRESS)
		return new Response('too many connections', { status: 429, headers: { 'retry-after': '30' } });
	const encoder = new TextEncoder();
	let cleanup = () => {};
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			let closed = false;
			const listeners: [keyof LiveEvents, (value: unknown) => void][] = [];
			clients++;
			if (address) perAddress.set(address, (perAddress.get(address) ?? 0) + 1);
			const send = (text: string) => {
				if (closed) return;
				// A reader this far behind is gone or stalled; drop it so memory stays bounded.
				if ((controller.desiredSize ?? 0) < -200) return cleanup();
				controller.enqueue(encoder.encode(text));
			};
			const heartbeat = setInterval(() => send(': ping\n\n'), heartbeatMs);
			cleanup = () => {
				if (closed) return;
				closed = true;
				clients--;
				if (address) {
					const left = (perAddress.get(address) ?? 1) - 1;
					if (left > 0) perAddress.set(address, left);
					else perAddress.delete(address);
				}
				clearInterval(heartbeat);
				signal.removeEventListener('abort', cleanup);
				for (const [name, fn] of listeners) bus.off(name, fn as never);
				try {
					controller.close();
				} catch {
					// already cancelled
				}
			};
			send('retry: 5000\n\n');
			for (const name of EVENTS) {
				const fn = (value: unknown) => send(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`);
				listeners.push([name, fn]);
				bus.on(name, fn as never);
			}
			signal.addEventListener('abort', cleanup);
			if (signal.aborted) cleanup();
		},
		cancel: () => cleanup()
	});
	return new Response(body, {
		headers: {
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache, no-transform',
			'x-accel-buffering': 'no'
		}
	});
}
