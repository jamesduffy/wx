import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { PushSubscribeRequest } from '../../types';

export const MAX_SUBSCRIPTIONS = 1000;
/** Consecutive failures before a subscription is dropped: requests refused, then anything else. */
const MAX_REFUSED = 3;
const MAX_FAILED = 10;

export class Store {
	private db: DatabaseSync;

	constructor(path: string) {
		this.db = new DatabaseSync(path);
		this.db.exec(`
			PRAGMA journal_mode = WAL;
			PRAGMA busy_timeout = 5000;
			CREATE TABLE IF NOT EXISTS subscriptions (
				endpoint TEXT PRIMARY KEY,
				p256dh TEXT NOT NULL,
				auth TEXT NOT NULL,
				kinds TEXT NOT NULL,
				quiet_start INTEGER,
				quiet_end INTEGER,
				failures INTEGER NOT NULL DEFAULT 0
			);
			CREATE TABLE IF NOT EXISTS cooldowns (key TEXT PRIMARY KEY, sent INTEGER NOT NULL);
		`);
		const columns = this.db.prepare('PRAGMA table_info(subscriptions)').all() as { name: string }[];
		if (!columns.some((c) => c.name === 'failures')) {
			this.db.exec('ALTER TABLE subscriptions ADD COLUMN failures INTEGER NOT NULL DEFAULT 0');
		}
	}

	/** The stored keys for an endpoint, if it is subscribed. */
	keysFor(endpoint: string): { p256dh: string; auth: string } | undefined {
		return this.db.prepare('SELECT p256dh, auth FROM subscriptions WHERE endpoint = ?').get(endpoint) as
			| { p256dh: string; auth: string }
			| undefined;
	}

	full(max = MAX_SUBSCRIPTIONS): boolean {
		const row = this.db.prepare('SELECT COUNT(*) AS n FROM subscriptions').get() as { n: number };
		return row.n >= max;
	}

	/** Records a delivery outcome: null for success, otherwise the HTTP status (0 if none). */
	report(endpoint: string, status: number | null): void {
		if (status === 404 || status === 410) return this.remove(endpoint);
		if (status === 429) return; // we are sending too fast; not the subscription's fault
		if (status === null) {
			this.db.prepare('UPDATE subscriptions SET failures = 0 WHERE endpoint = ?').run(endpoint);
			return;
		}
		const row = this.db
			.prepare('UPDATE subscriptions SET failures = failures + 1 WHERE endpoint = ? RETURNING failures')
			.get(endpoint) as { failures: number } | undefined;
		const limit = status === 400 || status === 403 ? MAX_REFUSED : MAX_FAILED;
		if (row && row.failures >= limit) this.remove(endpoint);
	}

	/** Returns false when the subscription cap is reached. Updating an existing one always works. */
	upsert(req: PushSubscribeRequest, max = MAX_SUBSCRIPTIONS): boolean {
		const { endpoint, keys } = req.subscription;
		if (!this.keysFor(endpoint) && this.full(max)) return false;
		this.db
			.prepare(
				'INSERT OR REPLACE INTO subscriptions (endpoint, p256dh, auth, kinds, quiet_start, quiet_end) VALUES (?, ?, ?, ?, ?, ?)'
			)
			.run(endpoint, keys.p256dh, keys.auth, JSON.stringify(req.kinds), req.quietStart, req.quietEnd);
		return true;
	}

	remove(endpoint: string): void {
		this.db.prepare('DELETE FROM subscriptions WHERE endpoint = ?').run(endpoint);
	}

	all(): PushSubscribeRequest[] {
		return this.db
			.prepare('SELECT * FROM subscriptions')
			.all()
			.map((r: any) => ({
				subscription: { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } },
				kinds: JSON.parse(r.kinds),
				quietStart: r.quiet_start,
				quietEnd: r.quiet_end
			}));
	}

	lastSent(key: string): number | undefined {
		const row = this.db.prepare('SELECT sent FROM cooldowns WHERE key = ?').get(key) as { sent: number } | undefined;
		return row?.sent;
	}

	markSent(key: string, time: number): void {
		this.db.prepare('INSERT OR REPLACE INTO cooldowns VALUES (?, ?)').run(key, time);
	}
}

let shared: Store | null = null;

/** Opened on first use so that importing this module (e.g. during build) touches no files. */
export function getStore(dataDir: string): Store {
	if (!shared) {
		mkdirSync(dataDir, { recursive: true });
		shared = new Store(join(dataDir, 'push.db'));
	}
	return shared;
}
