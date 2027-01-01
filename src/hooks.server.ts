import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { startCollector, stopCollector } from '#lib/server/collector.ts';
import { startNotifier } from '#lib/server/push.ts';
import { withSecurityHeaders } from '#lib/server/headers.ts';
import { installStaticHeaders } from '#lib/server/static-headers.ts';

let started = false;

export const init: ServerInit = async () => {
	if (building) return;
	installStaticHeaders();
	await startCollector();
	if (!started) {
		started = true;
		startNotifier();
		// Emitted by adapter-node once the HTTP server has closed.
		process.once('sveltekit:shutdown', stopCollector);
	}
};

export const handle: Handle = async ({ event, resolve }) => withSecurityHeaders(await resolve(event));
