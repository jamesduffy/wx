// Tempest (WeatherFlow) REST and WebSocket client. Formats follow the published swagger spec
// (weatherflow.github.io/Tempest/api/swagger/swagger.json) and WebSocket reference (ws.html).
import WebSocket from 'ws';
import type { Condition, DayForecast, Forecast, HourForecast } from '../types';
import type { Obs } from './db';
import { getJson, warn } from './http';
import { dewPoint, feelsLike, seaLevelPressure } from './meteo';

const REST = 'https://swd.weatherflow.com/swd/rest';
const SOCKET = 'wss://ws.weatherflow.com/swd/data';

export interface Station {
	stationId: number;
	deviceId: number;
	serial: string; // server-only: matches local broadcasts to this station
	latitude: number | null;
	longitude: number | null;
	elevation: number | null; // sensor height above sea level, m
	firmware: string | null;
	created: number | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

type Json = Record<string, any>; // upstream payloads; every field is checked before use

export function parseStations(body: unknown, stationId: number | null): Station {
	// The swagger spec calls this list `locations`; other clients see `stations`.
	const stations: Json[] = (body as Json)?.stations ?? (body as Json)?.locations ?? [];
	for (const s of stations) {
		if (stationId !== null && s.station_id !== stationId) continue;
		const device = (s.devices ?? []).find((d: Json) => d.device_type === 'ST' && d.serial_number);
		if (!device) continue;
		return {
			stationId: s.station_id,
			deviceId: device.device_id,
			serial: String(device.serial_number),
			latitude: num(s.latitude),
			longitude: num(s.longitude),
			// Without an elevation no sea-level pressure can be computed; it is left empty, not guessed.
			elevation: num(s.station_meta?.elevation) === null ? null : s.station_meta.elevation + (num(device.device_meta?.agl) ?? 0),
			firmware: device.firmware_revision != null ? String(device.firmware_revision) : null,
			created: num(s.created_epoch) !== null ? s.created_epoch * 1000 : null
		};
	}
	throw new Error('no matching station with an active Tempest device');
}

/** Converts one `obs_st` array (see the index layout in the docs) into a stored row. */
export function parseObsSt(o: unknown[], elevation: number | null): Obs | null {
	const time = num(o?.[0]);
	if (time === null) return null;
	const temp = num(o[7]);
	const humidity = num(o[8]);
	const station = num(o[6]);
	const wind = num(o[2]);
	// Precipitation analysis type 1 means the owner displays Rain Check values.
	const rain = num(o[21]) === 1 ? (num(o[19]) ?? num(o[12])) : num(o[12]);
	return {
		time: time * 1000,
		airTemp: temp,
		feelsLike: temp !== null && humidity !== null && wind !== null ? feelsLike(temp, humidity, wind) : null,
		humidity,
		dewPoint: temp !== null && humidity !== null ? dewPoint(temp, humidity) : null,
		pressure: station !== null && elevation !== null ? seaLevelPressure(station, elevation) : null,
		stationPressure: station,
		windLull: num(o[1]),
		windAvg: wind,
		windGust: num(o[3]),
		windDir: num(o[4]),
		rain,
		uv: num(o[10]),
		solarRadiation: num(o[11]),
		illuminance: num(o[9]),
		strikes: num(o[15]),
		strikeDistance: num(o[14]),
		battery: num(o[16]),
		intervalMin: num(o[17])
	};
}

/**
 * A long window may come back in coarser buckets than the device's report interval. The typical
 * spacing of the rows then gives the period each one covers (and accumulates rain over).
 */
function markResolution(rows: Obs[]): Obs[] {
	if (rows.length < 3) return rows;
	const times = rows.map((r) => r.time).sort((a, b) => a - b);
	const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
	const minutes = Math.round(gaps[Math.floor(gaps.length / 2)] / 60_000);
	return rows.map((r) => (minutes > (r.intervalMin ?? 1) ? { ...r, intervalMin: minutes } : r));
}

export function parseObservations(body: unknown, elevation: number | null): Obs[] {
	const b = body as Json;
	if (b?.type && b.type !== 'obs_st') throw new Error('unexpected observation type');
	// A successful response for an empty window has `obs: null`.
	if (!Array.isArray(b?.obs)) {
		if (b?.status?.status_code === 0 || b?.type === 'obs_st' || b?.obs === null) return [];
		throw new Error('observation response without data');
	}
	return markResolution(b.obs.map((o: unknown[]) => parseObsSt(o, elevation)).filter((o: Obs | null): o is Obs => o !== null));
}

export function iconCondition(icon: unknown, text?: unknown): Condition {
	const i = String(icon ?? '');
	if (i.includes('thunderstorm')) return 'storm';
	if (i.includes('snow') || i.includes('sleet')) return 'snow';
	if (i.startsWith('possibly-rainy') || text === 'Very Light Rain') return 'drizzle';
	if (i === 'rainy') return 'rain';
	if (i === 'foggy') return 'fog';
	if (i === 'cloudy') return 'cloudy';
	if (i.startsWith('partly-cloudy') || i === 'windy') return 'partly-cloudy';
	return 'clear';
}

/**
 * Allow-list mapping of better_forecast (requested in metric units). Either list may be missing,
 * not both. A chance of precipitation the provider does not give is null, never zero.
 */
export function parseForecast(body: unknown, now = Date.now()): Forecast {
	const b = body as Json;
	const rawDaily: Json[] = b?.forecast?.daily ?? [];
	const rawHourly: Json[] = b?.forecast?.hourly ?? [];
	if (!rawDaily.length && !rawHourly.length) throw new Error('forecast response without data');
	// A missing value takes the previous entry's; entries before any value exists are dropped.
	const carry = () => {
		const last: Record<string, number> = {};
		return (values: Record<string, unknown>): Record<string, number> | null => {
			for (const [key, v] of Object.entries(values)) if (num(v) !== null) last[key] = v as number;
			return Object.keys(values).every((k) => k in last) ? { ...last } : null;
		};
	};
	const optional = () => {
		let last: number | null = null;
		return (v: unknown) => (last = num(v) ?? last);
	};
	const hourValues = carry();
	const hourChance = optional();
	const upcoming = rawHourly.filter((h) => h.time * 1000 > now - 3_600_000).slice(0, 48);
	const hourly: HourForecast[] = upcoming.flatMap((h) => {
		const precipProbability = hourChance(h.precip_probability);
		const v = hourValues({ airTemp: h.air_temperature, windAvg: h.wind_avg, windDir: h.wind_direction });
		if (!v) return [];
		return [{
			time: h.time * 1000,
			condition: iconCondition(h.icon, h.conditions),
			airTemp: v.airTemp,
			precipProbability,
			windAvg: v.windAvg,
			windDir: v.windDir
		}];
	});
	// Daily highs and lows are never borrowed from another day.
	const dayChance = optional();
	const daily: DayForecast[] = rawDaily.slice(0, 10).flatMap((d) => {
		const precipProbability = dayChance(d.precip_probability);
		const high = num(d.air_temp_high);
		const low = num(d.air_temp_low);
		if (high === null || low === null) return [];
		return [{
			time: d.day_start_local * 1000,
			condition: iconCondition(d.icon, d.conditions),
			high,
			low,
			precipProbability,
			sunrise: (num(d.sunrise) ?? 0) * 1000, // replaced before publishing
			sunset: (num(d.sunset) ?? 0) * 1000
		}];
	});
	if (!hourly.length && !daily.length) {
		const missing = (rows: Json[], keys: string[]) =>
			keys.filter((k) => rows.every((r) => num(r[k]) === null)).join(', ') || 'nothing in every entry';
		throw new Error(
			'forecast response without usable values: ' +
			`${upcoming.length} upcoming hourly entries (missing ${missing(upcoming, ['air_temperature', 'wind_avg', 'wind_direction'])}), ` +
			`${rawDaily.length} daily entries (missing ${missing(rawDaily, ['air_temp_high', 'air_temp_low'])})`
		);
	}
	const c = b.current_conditions;
	const condition = c?.icon ? iconCondition(c.icon, c.conditions) : (hourly[0] ?? daily[0]).condition;
	return { fetchedAt: now, condition, hourly, daily };
}

export class TempestRest {
	constructor(private token: string) {}

	private get(label: string, path: string, params: Record<string, string | number> = {}) {
		const query = new URLSearchParams({ ...params, token: this.token } as Record<string, string>);
		return getJson(`tempest ${label}`, `${REST}${path}?${query}`);
	}

	stations() {
		return this.get('stations', '/stations');
	}

	/** Latest observation, or a window (1-minute data is available for windows of 5 days or less). */
	observations(deviceId: number, window?: { start: number; end: number }) {
		const params: Record<string, number> = window
			? { time_start: Math.floor(window.start / 1000), time_end: Math.floor(window.end / 1000) }
			: {};
		return this.get('observations', `/observations/device/${Math.trunc(deviceId)}`, params);
	}

	forecast(stationId: number) {
		return this.get('forecast', '/better_forecast', {
			station_id: stationId, units_temp: 'c', units_wind: 'mps', units_pressure: 'mb',
			units_precip: 'mm', units_distance: 'km'
		});
	}
}

export type StreamEvent =
	| { type: 'obs'; obs: unknown[] }
	| { type: 'rapidWind'; time: number; windAvg: number; windDir: number }
	| { type: 'rainStart'; time: number }
	| { type: 'strike'; time: number; distance: number };

export function parseMessage(raw: string, now = Date.now()): StreamEvent[] {
	let m: Json;
	try {
		m = JSON.parse(raw);
	} catch {
		return [];
	}
	switch (m?.type) {
		case 'obs_st':
			return (m.obs ?? []).map((obs: unknown[]) => ({ type: 'obs', obs }));
		case 'rapid_wind': {
			const [time, windAvg, windDir] = m.ob ?? [];
			if (num(time) === null || num(windAvg) === null || num(windDir) === null) return [];
			return [{ type: 'rapidWind', time: time * 1000, windAvg, windDir }];
		}
		case 'evt_precip':
			// The docs list no payload fields; real messages may carry evt: [epoch].
			return [{ type: 'rainStart', time: num(m.evt?.[0]) !== null ? m.evt[0] * 1000 : now }];
		case 'evt_strike': {
			const [time, distance] = m.evt ?? [];
			if (num(time) === null || num(distance) === null) return [];
			return [{ type: 'strike', time: time * 1000, distance }];
		}
		default:
			return [];
	}
}

/** One socket with exponential backoff and a silence watchdog. */
export function openStream(token: string, deviceId: number, onEvent: (e: StreamEvent) => void): () => void {
	let socket: WebSocket | null = null;
	let retry: NodeJS.Timeout | undefined;
	let watchdog: NodeJS.Timeout | undefined;
	let attempt = 0;
	let stopped = false;

	const connect = () => {
		socket = new WebSocket(`${SOCKET}?token=${encodeURIComponent(token)}`, { handshakeTimeout: 20_000 });
		const current = socket;
		const alive = () => {
			clearTimeout(watchdog);
			watchdog = setTimeout(() => current.terminate(), 180_000);
		};
		alive();
		current.on('open', () => {
			for (const type of ['listen_start', 'listen_rapid_start'])
				current.send(JSON.stringify({ type, device_id: deviceId, id: `wx-${type}` }));
		});
		current.on('message', (data) => {
			alive();
			attempt = 0;
			for (const event of parseMessage(data.toString())) {
				try {
					onEvent(event);
				} catch (e) {
					warn('tempest event', e);
				}
			}
		});
		current.on('error', (e) => warn('tempest socket', e));
		current.on('close', () => {
			clearTimeout(watchdog);
			if (stopped) return;
			const delay = Math.min(300_000, 2000 * 2 ** attempt++) * (0.75 + Math.random() / 2);
			retry = setTimeout(connect, delay);
		});
	};
	connect();

	return () => {
		stopped = true;
		clearTimeout(retry);
		clearTimeout(watchdog);
		socket?.terminate();
	};
}
