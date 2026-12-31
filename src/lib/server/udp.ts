// Tempest hub UDP broadcasts on the local network. Formats follow the official reference:
// weatherflow.github.io/Tempest/api/udp/v171/
import { createSocket } from 'node:dgram';
import { warn } from './http';

export const UDP_PORT = 50222;
const MAX_BYTES = 4096;
const DAY = 86_400_000;

export type UdpMessage = { serial: string } & (
	| { type: 'obs'; obs: unknown[][] }
	| { type: 'rapidWind'; time: number; windAvg: number; windDir: number }
	| { type: 'rainStart'; time: number }
	| { type: 'strike'; time: number; distance: number }
	| { type: 'deviceStatus'; time: number; rssi: number | null; voltage: number | null; firmware: string | null }
	| { type: 'hubStatus' }
);

const inRange = (v: unknown, min: number, max: number): number | null =>
	typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;

/** Plausible limits for each obs_st index; anything outside is treated as missing. */
const OBS_ST_LIMITS: [number, number][] = [
	[0, Infinity], [0, 120], [0, 120], [0, 150], [0, 360], [0, 3600], [500, 1100], [-60, 70], [0, 100],
	[0, 300_000], [0, 30], [0, 2000], [0, 200], [0, 3], [0, 100], [0, 100_000], [0, 6], [1, 60]
];

/** Returns null for anything malformed, implausibly timed, or of a type that is not used. */
export function parseUdp(data: Buffer | string, now = Date.now()): UdpMessage | null {
	if (data.length > MAX_BYTES) return null;
	let m: Record<string, unknown>;
	try {
		m = JSON.parse(data.toString());
	} catch {
		return null;
	}
	const serial = m?.serial_number;
	if (typeof serial !== 'string' || !serial || serial.length > 32) return null;
	/** Epoch seconds, rejecting clocks that are clearly wrong. */
	const when = (v: unknown) => inRange(v, (now - DAY) / 1000, (now + 300_000) / 1000);
	const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

	switch (m.type) {
		case 'obs_st': {
			const obs = list(m.obs).slice(0, 10)
				.filter((o): o is unknown[] => Array.isArray(o) && o.length >= 18 && when(o[0]) !== null)
				.map((o) => OBS_ST_LIMITS.map(([min, max], i) => inRange(o[i], min, max)));
			return obs.length ? { type: 'obs', serial, obs } : null;
		}
		case 'rapid_wind': {
			const [t, speed, dir] = list(m.ob);
			const time = when(t);
			const windAvg = inRange(speed, 0, 150);
			const windDir = inRange(dir, 0, 360);
			return time === null || windAvg === null || windDir === null
				? null : { type: 'rapidWind', serial, time: time * 1000, windAvg, windDir };
		}
		case 'evt_precip': {
			const time = when(list(m.evt)[0]);
			return time === null ? null : { type: 'rainStart', serial, time: time * 1000 };
		}
		case 'evt_strike': {
			const [t, d] = list(m.evt);
			const time = when(t);
			const distance = inRange(d, 0, 100);
			return time === null || distance === null ? null : { type: 'strike', serial, time: time * 1000, distance };
		}
		case 'device_status': {
			const time = when(m.timestamp);
			if (time === null) return null;
			const firmware = inRange(m.firmware_revision, 0, 1e6);
			return {
				type: 'deviceStatus', serial, time: time * 1000,
				rssi: inRange(m.rssi, -150, 0), voltage: inRange(m.voltage, 0, 6),
				firmware: firmware === null ? null : String(firmware)
			};
		}
		case 'hub_status':
			return { type: 'hubStatus', serial };
		default:
			return null;
	}
}

/**
 * Listens for broadcasts, sharing the port with other listeners. With `from`, packets from any
 * other source address are dropped. Returns a stop function.
 */
export function openUdp(port: number, onMessage: (m: UdpMessage) => void, from: string | null = null): () => void {
	let stopped = false;
	let retry: NodeJS.Timeout | undefined;
	let close = () => {};
	const listen = () => {
		const socket = createSocket({ type: 'udp4', reuseAddr: true });
		let open = true;
		close = () => {
			if (!open) return;
			open = false;
			socket.close();
		};
		socket.on('message', (data, sender) => {
			if (from && sender.address !== from) return;
			const message = parseUdp(data);
			if (!message) return;
			try {
				onMessage(message);
			} catch (e) {
				warn('udp message', e);
			}
		});
		socket.on('error', (e) => {
			warn('udp listener', e);
			close();
			if (!stopped) retry = setTimeout(listen, 30_000).unref();
		});
		socket.bind(port);
	};
	listen();
	return () => {
		stopped = true;
		clearTimeout(retry);
		close();
	};
}
