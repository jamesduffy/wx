import type { AlertKind } from '#lib/types.ts';

export interface Prefs {
	kinds: AlertKind[];
	quietStart: number | null;
	quietEnd: number | null;
}

const STORAGE = 'wx-push-prefs';

export function loadPrefs(): Prefs | null {
	try {
		return JSON.parse(localStorage.getItem(STORAGE) ?? 'null');
	} catch {
		return null;
	}
}

async function registration(): Promise<ServiceWorkerRegistration> {
	return Promise.race([
		navigator.serviceWorker.ready,
		new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The app is not ready yet. Reload and try again.')), 8000))
	]);
}

export async function currentSubscription(): Promise<PushSubscription | null> {
	return (await registration()).pushManager.getSubscription();
}

function decodeKey(key: string): Uint8Array<ArrayBuffer> {
	const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
	return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

class Rejected extends Error {}

async function send(method: 'POST' | 'DELETE', body: unknown) {
	const response = await fetch('/api/push/subscribe', {
		method,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!response.ok) {
		const Failure = response.status === 422 ? Rejected : Error;
		throw new Failure(response.status === 429
				? 'Too many changes. Try again in a few minutes.'
				: response.status === 422
					? "Your browser's push service did not accept this device. Please try again."
					: 'The server could not save this. Try again later.');
	}
}

/** Subscribes (or updates) this device. Permission must already be granted. */
export async function save(prefs: Prefs): Promise<void> {
	const reg = await registration();
	const response = await fetch('/api/push/key');
	if (!response.ok) throw new Error('Notifications are unavailable right now.');
	const key = decodeKey((await response.json()).key);

	let subscription = await reg.pushManager.getSubscription();
	const used = subscription?.options.applicationServerKey;
	if (subscription && used && new Uint8Array(used).join() !== key.join()) {
		await subscription.unsubscribe(); // the server's keys changed
		subscription = null;
	}
	subscription ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });

	try {
		await send('POST', { subscription: subscription.toJSON(), ...prefs });
	} catch (error) {
		if (error instanceof Rejected) await subscription.unsubscribe();
		throw error;
	}
	localStorage.setItem(STORAGE, JSON.stringify(prefs));
}

export async function remove(): Promise<void> {
	const subscription = await currentSubscription();
	if (subscription) {
		// unsubscribe locally even if the server call fails; the server prunes dead endpoints
		try {
			await send('DELETE', { endpoint: subscription.endpoint });
		} finally {
			await subscription.unsubscribe();
		}
	}
	localStorage.removeItem(STORAGE);
}
