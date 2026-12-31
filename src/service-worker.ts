/// <reference lib="webworker" />
// Offline shell and web push. Registered automatically by SvelteKit.
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

const sw = self as unknown as ServiceWorkerGlobalScope;

const SHELL = `wx-shell-${version}`;
const RUNTIME = `wx-runtime-${version}`;
const resolve = (path: string) => new URL(path, sw.location.href).pathname;
const PRECACHE = [...immutable, ...assets].map((a) => resolve(a.path)).filter((p) => p !== '/robots.txt');
const PRECACHED = new Set(PRECACHE);

const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Duffy WX</title><body style="font:16px system-ui;text-align:center;padding:4rem 1rem"><h1>Offline</h1><p>Duffy WX can't reach the weather station. Try again once you're connected.</p>`;

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(SHELL)
			// one failed file must not block installation
			.then((cache) => Promise.allSettled([...PRECACHE, '/'].map((p) => cache.add(p))))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys.filter((k) => k.startsWith('wx-') && k !== SHELL && k !== RUNTIME).map((k) => caches.delete(k))
				)
			)
			.then(() => sw.clients.claim())
	);
});

async function networkFirst(request: Request, navigation: boolean): Promise<Response> {
	const cache = await caches.open(RUNTIME);
	try {
		const response = await fetch(request);
		if (response.ok && !response.headers.get('cache-control')?.includes('no-store')) {
			// a full or broken cache must not turn a good response into an error
			await cache.put(request, response.clone()).catch(() => {});
		}
		return response;
	} catch (error) {
		const cached = (await cache.match(request)) ?? (await caches.match(request));
		if (cached) return cached;
		if (!navigation) throw error;
		return (
			(await cache.match('/')) ??
			(await caches.match('/')) ??
			new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } })
		);
	}
}

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return; // map and radar tiles are left to the browser
	// the live stream and push endpoints always go straight to the network
	if (url.pathname.startsWith('/api/live') || url.pathname.startsWith('/api/push')) return;

	if (PRECACHED.has(url.pathname)) {
		event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(request)));
	} else {
		event.respondWith(networkFirst(request, request.mode === 'navigate'));
	}
});

sw.addEventListener('push', (event) => {
	let data: { title?: string; body?: string; tag?: string; url?: string } = {};
	try {
		data = event.data?.json() ?? {};
	} catch {
		data = { body: event.data?.text() };
	}
	// every push must show a notification, or browsers revoke the subscription
	event.waitUntil(
		sw.registration.showNotification(data.title ?? 'Duffy WX', {
			body: data.body,
			tag: data.tag,
			icon: '/icons/icon-192.png',
			badge: '/icons/badge-96.png',
			data: { url: data.url ?? '/' }
		})
	);
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	let target = new URL(event.notification.data?.url ?? '/', sw.location.origin);
	if (target.origin !== sw.location.origin) target = new URL('/', sw.location.origin);
	event.waitUntil(
		sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
			const open = windows.find((w) => new URL(w.url).pathname === target.pathname) ?? windows[0];
			return open ? open.focus() : sw.clients.openWindow(target.href);
		})
	);
});
