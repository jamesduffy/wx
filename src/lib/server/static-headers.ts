import { subscribe } from 'node:diagnostics_channel';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HSTS } from './headers';

/**
 * adapter-node serves built and static files before SvelteKit's hooks run and offers no way to
 * set their headers, so they are set here as each request reaches the Node server. Headers a
 * response sets itself still win.
 */
export function staticHeaders({ request, response }: { request: IncomingMessage; response: ServerResponse }) {
	response.setHeader('strict-transport-security', HSTS);
	response.setHeader('x-content-type-options', 'nosniff');
	// Keeps a CDN or browser cache from delaying app updates.
	if (request.url?.split('?')[0] === '/service-worker.js') response.setHeader('cache-control', 'no-cache');
}

const globals = globalThis as typeof globalThis & { __wxStaticHeaders?: boolean };

export function installStaticHeaders() {
	if (globals.__wxStaticHeaders) return;
	globals.__wxStaticHeaders = true;
	subscribe('http.server.request.start', (message) =>
		staticHeaders(message as Parameters<typeof staticHeaders>[0])
	);
}
