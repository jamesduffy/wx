import { config } from './config';

/** Strips secrets and coordinates from anything headed for a log. */
export function scrub(text: string): string {
	let out = text;
	for (const secret of [config.tempestToken, config.purpleAirKey, config.vapidPrivate, config.tempestSerial, config.tempestHubIp, config.haToken])
		if (secret) out = out.split(secret).join('[redacted]');
	return out
		.replace(/(token|api_key|key)=[^&\s"']+/gi, '$1=[redacted]')
		.replace(/point=[^&\s"']+/gi, 'point=[redacted]')
		.replace(/-?\d{1,3}\.\d{3,}/g, '[n]');
}

export function warn(label: string, error: unknown): void {
	console.warn(`[wx] ${label}: ${scrub(error instanceof Error ? error.message : String(error))}`);
}

export class HttpError extends Error {
	constructor(label: string, readonly status: number) {
		super(`${label}: HTTP ${status}`);
	}
}

/** GET JSON. Errors carry only `label`, never the URL. */
export async function getJson(label: string, url: string, headers: Record<string, string> = {}): Promise<unknown> {
	let res: Response;
	try {
		res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
	} catch (e) {
		throw new Error(`${label}: request failed (${e instanceof Error ? e.name : 'unknown'})`);
	}
	if (!res.ok) throw new HttpError(label, res.status);
	try {
		return await res.json();
	} catch {
		throw new Error(`${label}: invalid JSON`);
	}
}
