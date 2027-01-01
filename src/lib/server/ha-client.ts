// Home Assistant WebSocket API (developers.home-assistant.io/docs/api/websocket). Strictly
// read-only: the single service this client can call is weather.get_forecasts.
import WebSocket from 'ws';
import type { HaState, RegistryEntry } from './ha-map';
import { warn } from './http';

export interface StatisticRow {
	start: number;
	mean?: number | null;
	min?: number | null;
	max?: number | null;
	change?: number | null;
}

export interface HaSession {
	states(): Promise<HaState[]>;
	registry(): Promise<RegistryEntry[]>;
	subscribeStates(onChange: (entityId: string, state: HaState | null) => void): Promise<void>;
	statistics(ids: string[], start: number, end: number, period: 'hour' | '5minute'): Promise<Record<string, StatisticRow[]>>;
	forecast(entityId: string, type: 'daily' | 'twice_daily' | 'hourly'): Promise<Record<string, unknown>[]>;
}

export function socketUrl(base: string): string {
	const url = new URL(base);
	url.protocol = url.protocol === 'https:' || url.protocol === 'wss:' ? 'wss:' : 'ws:';
	url.pathname = `${url.pathname.replace(/\/$/, '')}/api/websocket`;
	return url.href;
}

/** Keeps one authenticated connection, reconnecting with backoff. Returns a stop function. */
export function connectHa(
	url: string,
	token: string,
	onReady: (session: HaSession) => void,
	onClose: () => void
): () => void {
	let socket: WebSocket | null = null;
	let retry: NodeJS.Timeout | undefined;
	let stopped = false;
	let attempt = 0;

	const connect = () => {
		const ws = (socket = new WebSocket(socketUrl(url), { handshakeTimeout: 20_000, maxPayload: 64 * 1024 * 1024 }));
		let nextId = 1;
		let rejected = false;
		let heard = Date.now();
		let heartbeat: NodeJS.Timeout | undefined;
		const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
		const events = new Map<number, (event: any) => void>();

		const request = <T>(message: Record<string, unknown>, onEvent?: (event: any) => void): Promise<T> =>
			new Promise((resolve, reject) => {
				if (ws.readyState !== WebSocket.OPEN) return reject(new Error('not connected'));
				const id = nextId++;
				if (onEvent) events.set(id, onEvent);
				const timer = setTimeout(() => {
					pending.delete(id);
					reject(new Error(`${message.type}: timed out`));
				}, 60_000);
				pending.set(id, { resolve, reject, timer });
				ws.send(JSON.stringify({ id, ...message }));
			});

		const session: HaSession = {
			states: () => request({ type: 'get_states' }),
			registry: () => request({ type: 'config/entity_registry/list' }),
			subscribeStates: (onChange) =>
				request({ type: 'subscribe_events', event_type: 'state_changed' }, (e) => onChange(e.data.entity_id, e.data.new_state)),
			statistics: (ids, start, end, period) =>
				request({
					type: 'recorder/statistics_during_period', statistic_ids: ids, period,
					start_time: new Date(start).toISOString(), end_time: new Date(end).toISOString(),
					types: ['mean', 'min', 'max', 'change']
				}),
			forecast: async (entityId, type) => {
				const result = await request<{ response?: Record<string, { forecast?: Record<string, unknown>[] }> }>({
					type: 'call_service', domain: 'weather', service: 'get_forecasts',
					target: { entity_id: entityId }, service_data: { type }, return_response: true
				});
				return result.response?.[entityId]?.forecast ?? [];
			}
		};

		ws.on('message', (data) => {
			heard = Date.now();
			let m: any;
			try {
				m = JSON.parse(data.toString());
			} catch {
				return;
			}
			try {
				if (m.type === 'auth_required') {
					ws.send(JSON.stringify({ type: 'auth', access_token: token }));
				} else if (m.type === 'auth_invalid') {
					rejected = true;
					console.warn('[wx] Home Assistant rejected HA_TOKEN: create a new long-lived access token. Retrying in 30 minutes.');
					ws.close();
				} else if (m.type === 'auth_ok') {
					attempt = 0;
					console.log('[wx] connected to Home Assistant');
					heartbeat = setInterval(() => {
						if (Date.now() - heard > 90_000) return ws.terminate();
						request({ type: 'ping' }).catch(() => {});
					}, 30_000);
					onReady(session);
				} else if (m.type === 'event') {
					events.get(m.id)?.(m.event);
				} else if (m.type === 'result' || m.type === 'pong') {
					const p = pending.get(m.id);
					if (!p) return;
					pending.delete(m.id);
					clearTimeout(p.timer);
					if (m.type === 'pong' || m.success) p.resolve(m.result);
					else p.reject(new Error(`Home Assistant refused the request: ${String(m.error?.code)}`));
				}
			} catch (e) {
				warn('home assistant message', e);
			}
		});
		ws.on('error', (e) => warn('home assistant socket', new Error((e as NodeJS.ErrnoException).code ?? 'connection failed')));
		ws.on('close', () => {
			clearInterval(heartbeat);
			for (const p of pending.values()) {
				clearTimeout(p.timer);
				p.reject(new Error('connection closed'));
			}
			pending.clear();
			if (stopped) return;
			onClose();
			// Repeated bad logins can get the server's address banned, so wait much longer.
			const delay = rejected ? 30 * 60_000 : Math.min(300_000, 2000 * 2 ** attempt++);
			retry = setTimeout(connect, delay).unref();
		});
	};
	connect();

	return () => {
		stopped = true;
		clearTimeout(retry);
		socket?.terminate();
	};
}
