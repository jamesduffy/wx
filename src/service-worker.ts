/// <reference lib="webworker" />
// Offline shell and web push. Registered automatically by SvelteKit.
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

const sw = self as unknown as ServiceWorkerGlobalScope;

const SHELL = `wx-shell-${version}`;
const RUNTIME = `wx-runtime-${version}`;
const resolve = (path: string) => new URL(path, sw.location.href).pathname;
const IMMUTABLE = new Set(immutable.map((a) => resolve(a.path)));
const STATIC = new Set(assets.map((a) => resolve(a.path)).filter((p) => p !== '/robots.txt'));

const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Duffy WX</title><body style="font:16px system-ui;text-align:center;padding:4rem 1rem"><h1>Offline</h1><p>Duffy WX can't reach the weather station. Try again once you're connected.</p>`;

/**
 * Static files, the home page and only the code that page names. Code loaded on demand (the
 * radar map's library is about 1 MB) is cached when it is first used, not on the first visit.
 */
async function precache() {
	const cache = await caches.open(SHELL);
	// past the browser cache and, thanks to the query, any copy a CDN is still holding
	const fresh = (path: string) => fetch(`${path}?v=${version}`, { cache: 'reload' });
	const store = async (key: string, response: Response) => {
		if (response.ok) await cache.put(key, response);
	};
	const home = async () => {
		const response = await fresh('/');
		if (!response.ok) return;
		const html = await response.clone().text();
		await cache.put('/', response);
		const named = new Set([...html.matchAll(/_app\/immutable\/[\w./-]+/g)].map((m) => resolve(m[0])));
		await Promise.allSettled([...named].filter((p) => IMMUTABLE.has(p)).map((p) => cache.add(p)));
	};
	// one failed file must not block installation
	await Promise.allSettled([...[...STATIC].map(async (p) => store(p, await fresh(p))), home()]);
}

sw.addEventListener('install', (event) => {
	event.waitUntil(precache().then(() => sw.skipWaiting()));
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
		// Pages load their files by relative path and show their own content, so the saved
		// home page can only stand in for "/", never for another address.
		const home = new URL(request.url).pathname === '/' ? await caches.match('/', { ignoreSearch: true }) : null;
		return home ?? new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
	}
}

/** For files whose content is fixed for this version of the app. */
async function cacheFirst(request: Request, key: string): Promise<Response> {
	const hit = await caches.match(key);
	if (hit) return hit;
	const response = await fetch(request);
	if (response.ok) {
		const cache = await caches.open(SHELL);
		await cache.put(key, response.clone()).catch(() => {});
	}
	return response;
}

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return; // map and radar tiles are left to the browser
	// the live stream and push endpoints always go straight to the network
	if (url.pathname.startsWith('/api/live') || url.pathname.startsWith('/api/push')) return;

	// share cards are for link previews, and each versioned address would be kept forever
	if (url.pathname === '/og.png') return;

	if (IMMUTABLE.has(url.pathname) || STATIC.has(url.pathname)) {
		event.respondWith(cacheFirst(request, url.pathname));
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
