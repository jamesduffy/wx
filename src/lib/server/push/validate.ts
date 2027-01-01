import { ECDH } from 'node:crypto';
import type { AlertKind, PushSubscribeRequest } from '../../types';

export const ALERT_KINDS: readonly AlertKind[] = ['rain', 'lightning', 'wind', 'freeze', 'air', 'nws'];

// The server POSTs to whatever endpoint a visitor gives us, so only real push services are allowed (SSRF).
const EXACT_HOSTS = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']);
const HOST_SUFFIXES = ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];

export function allowedEndpoint(value: unknown): value is string {
	if (typeof value !== 'string' || value.length > 1024) return false;
	// printable ASCII only, so URL parsers cannot disagree about the host
	if (!/^https:\/\/[\x21-\x7e]+$/.test(value) || value.includes('\\')) return false;
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	if (url.username || url.password || url.port || url.hash) return false;
	const host = url.hostname;
	// the authority as written must be the parsed host (no encoded or odd forms)
	if (value.slice(8).split(/[/?#]/)[0].toLowerCase().replace(/:443$/, '') !== host) return false;
	if (!EXACT_HOSTS.has(host) && !HOST_SUFFIXES.some((s) => host.endsWith(s))) return false;
	// One spelling per address, so variants cannot be stored as separate subscriptions.
	if (value !== url.href) return false;
	// Windows puts its token in the query; no other service uses one.
	if (host.endsWith('.notify.windows.com')) return true;
	return /^(\/[A-Za-z0-9_.~:=-]+)+$/.test(value.slice(url.origin.length));
}

function base64urlBytes(value: unknown): Buffer | null {
	if (typeof value !== 'string' || value.length > 200 || !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return null;
	return Buffer.from(value, 'base64url');
}

function validKeys(p256dh: unknown, auth: unknown): boolean {
	const point = base64urlBytes(p256dh);
	const secret = base64urlBytes(auth);
	if (!point || point.length !== 65 || point[0] !== 4 || secret?.length !== 16) return false;
	try {
		ECDH.convertKey(point, 'prime256v1'); // throws if the point is not on the curve
		return true;
	} catch {
		return false;
	}
}

const isHour = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 23;

/** Returns a clean copy containing only the known fields, or null. */
export function parseSubscribe(body: unknown): PushSubscribeRequest | null {
	if (!body || typeof body !== 'object') return null;
	const { subscription, kinds, quietStart, quietEnd } = body as Record<string, any>;
	const endpoint = subscription?.endpoint;
	const keys = subscription?.keys;
	if (!allowedEndpoint(endpoint) || !validKeys(keys?.p256dh, keys?.auth)) return null;
	if (!Array.isArray(kinds) || kinds.length === 0 || kinds.length > ALERT_KINDS.length) return null;
	if (!kinds.every((k) => ALERT_KINDS.includes(k))) return null;
	const noQuiet = quietStart === null && quietEnd === null;
	if (!noQuiet && !(isHour(quietStart) && isHour(quietEnd))) return null;
	return {
		subscription: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
		kinds: [...new Set(kinds as AlertKind[])],
		quietStart,
		quietEnd
	};
}
