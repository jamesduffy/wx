import type { LiveEvents, Snapshot } from '../types';

export type Moment = { kind: 'strike' | 'rain' | 'gust'; at: number };

/** Snapshot kept fresh by /api/live, with periodic and on-reconnect refetches. */
export class Live {
	snapshot: Snapshot | null = $state(null);
	rapid: LiveEvents['rapidWind'] | null = $state(null);
	moment: Moment | undefined = $state();
	connected = $state(false);
	now = $state(0);
	/** True when the browser is offline or the site cannot be reached. */
	offline = $state(false);
	/** Bumped when the page returns to the foreground, so charts and records refetch. */
	epoch = $state(0);

	constructor(initial: Snapshot | null) {
		this.snapshot = initial;
		this.now = initial?.generatedAt ?? Date.now();
	}

	async refresh() {
		try {
			const res = await fetch('/api/snapshot', { signal: AbortSignal.timeout(10_000) });
			if (res.ok) this.snapshot = await res.json();
			this.offline = !res.ok;
		} catch {
			// Keep the last known reading; its age is shown.
			this.offline = true;
		}
	}

	/** Call from onMount; returns the cleanup. */
	start() {
		let source: EventSource | null = null;
		let retry: ReturnType<typeof setTimeout> | undefined;
		let delay = 2000;
		let stopped = false;

		const connect = () => {
			if (stopped) return;
			source = new EventSource('/api/live');
			const on = <K extends keyof LiveEvents>(key: K, apply: (v: LiveEvents[K]) => void) =>
				source!.addEventListener(key, (e) => {
					try {
						apply(JSON.parse((e as MessageEvent).data));
					} catch {
						// Ignore a malformed event.
					}
				});
			source.onopen = () => {
				this.connected = true;
				this.offline = false;
				delay = 2000;
				void this.refresh();
			};
			source.onerror = () => {
				this.connected = false;
				void this.refresh();
				// The browser retries dropped streams itself, but gives up after an HTTP error.
				if (source?.readyState === EventSource.CLOSED) {
					retry = setTimeout(connect, delay);
					delay = Math.min(delay * 2, 60_000);
				}
			};
			on('current', (v) => this.snapshot && (this.snapshot.current = v));
			on('air', (v) => this.snapshot && (this.snapshot.air = v));
			on('alerts', (v) => this.snapshot && (this.snapshot.alerts = v));
			on('forecast', (v) => this.snapshot && (this.snapshot.forecast = v));
			on('rapidWind', (v) => {
				const before = this.rapid?.windAvg ?? this.snapshot?.current?.windAvg ?? 0;
				if (v.windAvg >= 5 && v.windAvg - before >= 2) this.moment = { kind: 'gust', at: v.time };
				this.rapid = v;
			});
			on('rainStart', (v) => (this.moment = { kind: 'rain', at: v.time }));
			on('strike', (v) => {
				this.moment = { kind: 'strike', at: v.time };
				const c = this.snapshot?.current;
				if (c) {
					c.strikesLastHour = (c.strikesLastHour ?? 0) + 1;
					c.lastStrikeTime = v.time;
					c.lastStrikeDistance = v.distance;
				}
			});
		};

		connect();
		this.now = Date.now();
		const tick = setInterval(() => (this.now = Date.now()), 1000);
		const poll = setInterval(() => void this.refresh(), 5 * 60_000);
		const visible = () => {
			if (document.visibilityState !== 'visible') return;
			this.now = Date.now();
			this.epoch += 1;
			void this.refresh();
		};
		const gone = () => (this.offline = true);
		document.addEventListener('visibilitychange', visible);
		window.addEventListener('online', visible);
		window.addEventListener('offline', gone);
		if (!navigator.onLine) this.offline = true;

		return () => {
			stopped = true;
			clearTimeout(retry);
			clearInterval(tick);
			clearInterval(poll);
			document.removeEventListener('visibilitychange', visible);
			window.removeEventListener('online', visible);
			window.removeEventListener('offline', gone);
			source?.close();
		};
	}

	/** Latest wind, preferring the 3-second reading when it is newer. */
	get wind() {
		const c = this.snapshot?.current;
		if (this.rapid && (!c || this.rapid.time >= c.time)) return { speed: this.rapid.windAvg, dir: this.rapid.windDir };
		return c && c.windAvg !== null && c.windDir !== null ? { speed: c.windAvg, dir: c.windDir } : null;
	}
}
