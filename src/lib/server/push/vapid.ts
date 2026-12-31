import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateVAPIDKeys } from 'web-push';
import { config } from '../config';

export interface VapidKeys {
	publicKey: string;
	privateKey: string;
}

/** Keys from the environment if both are set, otherwise generated once and kept in dataDir. */
export function loadKeys(dataDir: string, envPublic: string | null, envPrivate: string | null): VapidKeys {
	if (envPublic && envPrivate) return { publicKey: envPublic, privateKey: envPrivate };
	const file = join(dataDir, 'vapid.json');
	const read = (): VapidKeys => JSON.parse(readFileSync(file, 'utf8'));
	try {
		return read();
	} catch (error) {
		// never overwrite an unreadable key file: every existing subscription depends on it
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
	}
	mkdirSync(dataDir, { recursive: true });
	const keys = generateVAPIDKeys();
	writeFileSync(file, JSON.stringify(keys), { mode: 0o600, flag: 'wx' });
	return keys;
}

let cached: VapidKeys | null = null;

export function vapidKeys(): VapidKeys {
	return (cached ??= loadKeys(config.dataDir, config.vapidPublic, config.vapidPrivate));
}
