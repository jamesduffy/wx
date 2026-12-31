import { join } from 'node:path';
import type {
	AirQuality, Condition, Current, Forecast, PublicLocation, Snapshot, StationInfo, WeatherAlert
} from '../types';
import { aqiCategory } from './aqi';
import { bus } from './bus';
import { config } from './config';
import { Store, type Obs } from './db';
import { HttpError, warn } from './http';
import { airDensity, dewPoint, feelsLike, wetBulb } from './meteo';
import { mockAir, mockAlerts, mockForecast, mockHistory, mockObs, mockWeather } from './mock';
import { newSecret, offsetLocation, PLACEHOLDER, PUBLIC_RADIUS_M } from './location';
import { fetchAlerts } from './nws';
import { fetchAir } from './purpleair';
import { round, roundCurrent, roundForecast } from './round';
import { sunMoon, sunTimes } from './sunmoon';
import { openStream, parseForecast, parseObservations, parseObsSt, parseStations, TempestRest, type Station, type StreamEvent } from './tempest';
import { addDays, dateLabel, dayStart, localHour } from './time';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Below the documented 5-day limit for 1-minute data. */
const WINDOW = 4 * DAY;

interface State {
	store: Store | null;
	station: Station | null;
	latest: Obs | null;
	forecast: Forecast | null;
	air: AirQuality | null;
	alerts: WeatherAlert[];
	alertsFetched: number;
	location: PublicLocation | null;
	liveStrikes: { time: number; distance: number }[];
	stops: (() => void)[];
	started: Promise<void> | null;
}

// Kept on globalThis so dev-server module reloads don't start a second collector.
const globals = globalThis as typeof globalThis & { __wxCollector?: State };
const state: State = (globals.__wxCollector ??= {
	store: null, station: null, latest: null, forecast: null, air: null, alerts: [], alertsFetched: 0,
	location: null, liveStrikes: [], stops: [], started: null
});

export function getStore(): Store | null {
	return state.store;
}

export function getPublicLocation(): PublicLocation | null {
	return state.location;
}

/** Runs `task` now and then `interval` ms after each run finishes; never overlaps. */
function every(interval: number, label: string, task: () => unknown) {
	let timer: NodeJS.Timeout | undefined;
	let stopped = false;
	const run = async () => {
		try {
			await task();
		} catch (e) {
			warn(label, e);
		}
		if (!stopped) timer = setTimeout(run, interval).unref();
	};
	void run();
	state.stops.push(() => {
		stopped = true;
		clearTimeout(timer);
	});
}

/** How far back a missing reading may be filled from: short for what drives comfort and alerts. */
const CORE_FILL = HOUR;
const OTHER_FILL = 7 * DAY;

/**
 * The published reading. A value missing from `obs` is the last one the sensor reported; if there
 * is none recent enough the whole reading is withheld rather than showing a made-up number.
 * Derived values use sea-level pressure only, so station pressure (and so elevation) stays private.
 */
export function currentFrom(obs: Obs, store: Store): Current | null {
	const tz = store.timeZone;
	const today = dayStart(obs.time, tz);
	const value = (column: keyof Obs, maxAge = OTHER_FILL): number | null =>
		obs[column] ?? store.recent(column, obs.time, maxAge)?.value ?? null;

	const temp = value('airTemp', CORE_FILL);
	const humidity = value('humidity', CORE_FILL);
	const pressure = value('pressure', CORE_FILL);
	const windAvg = value('windAvg');
	const windGust = value('windGust');
	const windLull = value('windLull');
	const windDir = value('windDir');
	const uv = value('uv');
	const solarRadiation = value('solarRadiation');
	const illuminance = value('illuminance');
	const rain = obs.rain !== null
		? { value: obs.rain, intervalMin: obs.intervalMin || 1 }
		: store.recent('rain', obs.time, CORE_FILL);
	if (temp === null || humidity === null || pressure === null || windAvg === null || windGust === null
		|| windLull === null || windDir === null || uv === null || solarRadiation === null
		|| illuminance === null || rain === null) return null;

	const before = store.pressureNear(obs.time - 3 * HOUR);
	const change = before === null ? 0 : pressure - before;
	// Rounded inputs, so derived values are functions of published numbers only.
	const t = round(temp);
	const rh = round(humidity, 0);
	const p = round(pressure);
	const wet = wetBulb(t, rh, p);
	const now = Date.now();
	state.liveStrikes = state.liveStrikes.filter((s) => s.time > now - HOUR);
	const stored = store.lastStrike();
	const live = state.liveStrikes.at(-1);
	const strike = live && (!stored || live.time > stored.time) ? live : stored;
	return roundCurrent({
		time: obs.time,
		airTemp: t,
		feelsLike: feelsLike(t, rh, windAvg),
		humidity: rh,
		dewPoint: dewPoint(t, rh),
		wetBulb: wet,
		deltaT: t - round(wet),
		airDensity: airDensity(t, p),
		pressure: p,
		pressureTrend: change > 1 ? 'rising' : change < -1 ? 'falling' : 'steady',
		windAvg,
		windGust,
		windLull,
		windDir,
		rainRate: (rain.value * 60) / rain.intervalMin,
		rainToday: store.total('rain', today, addDays(today, 1, tz)),
		rainYesterday: store.total('rain', addDays(today, -1, tz), today),
		uv,
		solarRadiation,
		illuminance,
		strikesLastHour: Math.max(store.total('strikes', now - HOUR, now + MINUTE), state.liveStrikes.length),
		lastStrikeTime: strike?.time ?? null,
		lastStrikeDistance: strike?.distance ?? null
	});
}

/** Adjusts the forecast's sky with what is measured now, and keeps sun times position-safe. */
function presentForecast(now: number): Forecast | null {
	const f = state.forecast;
	if (!f) return null;
	const { lat, lon } = state.location ?? PLACEHOLDER;
	let condition: Condition = f.condition;
	const obs = state.latest;
	if (obs && now - obs.time < 10 * MINUTE) {
		const rate = ((obs.rain ?? 0) * 60) / (obs.intervalMin || 1);
		if (rate > 0 && condition !== 'storm' && condition !== 'snow') condition = rate < 0.5 ? 'drizzle' : 'rain';
	}
	if (state.air && state.air.aqi > 150 && ['clear', 'partly-cloudy', 'cloudy'].includes(condition)) condition = 'haze';
	return roundForecast({
		...f,
		condition,
		hourly: f.hourly.filter((h) => h.time > now - HOUR),
		// Sun times come from the public location, never from upstream (which uses the true one).
		daily: f.daily
			.filter((d) => d.time >= dayStart(now, config.timeZone) - HOUR)
			.map((d) => {
				const { sunrise, sunset } = sunTimes(d.time + 12 * HOUR, lat, lon, config.timeZone);
				return { ...d, sunrise, sunset };
			})
	});
}

export function getSnapshot(): Snapshot {
	const now = Date.now();
	const { lat, lon } = state.location ?? PLACEHOLDER;
	const air = state.air && now - state.air.time < 2 * HOUR ? state.air : null;
	return {
		generatedAt: now,
		current: state.latest && state.store ? currentFrom(state.latest, state.store) : null,
		forecast: presentForecast(now),
		air,
		alerts: state.alerts.filter((a) => a.expires > now),
		sunMoon: sunMoon(now, lat, lon, config.timeZone),
		mock: config.mock
	};
}

export function getStationInfo(): StationInfo {
	const obs = state.latest;
	return {
		online: !!obs && Date.now() - obs.time < 10 * MINUTE,
		lastObservation: obs?.time ?? null,
		batteryVolts: obs?.battery != null ? round(obs.battery, 2) : null,
		signalRssi: null, // not offered by the documented cloud API
		firmware: config.mock ? 'mock' : (state.station?.firmware ?? null),
		since: state.store?.firstObsTime() ?? null
	};
}

/** Stores observations; publishes if they include a newer reading. */
function ingest(rows: Obs[]) {
	const store = state.store!;
	store.insertObs(rows);
	const newest = rows.reduce<Obs | null>((a, b) => (!a || b.time > a.time ? b : a), null);
	if (!newest || (state.latest && newest.time <= state.latest.time)) return;
	state.latest = newest;
	// Backfilled history is stored silently; only fresh readings go to subscribers.
	if (Date.now() - newest.time >= 15 * MINUTE) return;
	const current = currentFrom(newest, store);
	if (current) bus.emit('current', current);
}

function setAlerts(alerts: WeatherAlert[]) {
	const key = (list: WeatherAlert[]) => JSON.stringify(list);
	const changed = key(alerts) !== key(state.alerts);
	state.alerts = alerts;
	state.alertsFetched = Date.now();
	if (changed) bus.emit('alerts', alerts);
}

function emitWind(time: number, windAvg: number, windDir: number) {
	bus.emit('rapidWind', { time, windAvg: round(windAvg), windDir: round(windDir, 0) % 360 });
}

function emitStrike(time: number, distance: number) {
	const strike = { time, distance: round(distance) };
	state.liveStrikes.push(strike);
	bus.emit('strike', strike);
}

function setAir(air: AirQuality) {
	state.store!.insertAir([air]);
	state.air = air;
	bus.emit('air', air);
}

function setForecast(forecast: Forecast) {
	state.forecast = forecast;
	bus.emit('forecast', presentForecast(Date.now())!);
}

function startMock() {
	const store = (state.store = new Store(':memory:', config.timeZone));
	state.location = { ...PLACEHOLDER, radiusM: PUBLIC_RADIUS_M };
	const now = Date.now();
	const history = mockHistory(now, config.timeZone);
	store.insertObs(history.obs);
	store.insertAir(history.air);
	state.latest = store.latestObs();
	state.air = history.air.at(-1) ?? null;
	if (config.mockAlert) state.alerts = mockAlerts(now, config.timeZone);

	let wasRaining = (state.latest?.rain ?? 0) > 0;
	every(MINUTE, 'mock observation', () => {
		const t = Date.now() - (Date.now() % MINUTE);
		if (state.latest && t <= state.latest.time) return;
		const obs = mockObs(t, config.timeZone);
		const raining = (obs.rain ?? 0) > 0;
		if (raining && !wasRaining) bus.emit('rainStart', { time: t });
		wasRaining = raining;
		if (obs.strikes) {
			emitStrike(t, obs.strikeDistance!);
		}
		ingest([obs]);
	});
	every(3000, 'mock wind', () => {
		const w = mockWeather(Date.now(), config.timeZone);
		emitWind(
			Date.now(),
			Math.max(0, w.windAvg + (Math.random() - 0.5) * 1.2),
			(w.windDir + (Math.random() - 0.5) * 20 + 360) % 360
		);
	});
	every(15 * MINUTE, 'mock forecast', () =>
		setForecast(mockForecast(Date.now(), PLACEHOLDER.lat, PLACEHOLDER.lon, config.timeZone))
	);
	every(10 * MINUTE, 'mock air', () => setAir(mockAir(Date.now())));
}

/** Derives the public circle from the true position and remembers it across restarts. */
function updateLocation(station: Station | null) {
	const store = state.store!;
	const lat = config.latitude ?? station?.latitude ?? null;
	const lon = config.longitude ?? station?.longitude ?? null;
	if (lat === null || lon === null) return;
	let secret = config.locationSecret ?? store.getMeta('locationSecret');
	if (!secret) store.setMeta('locationSecret', (secret = newSecret()));
	state.location = offsetLocation(lat, lon, secret);
	store.setMeta('publicLocation', JSON.stringify(state.location));
}

/**
 * History sync: walks forward from a persisted cursor to now in small windows. The same loop does
 * the initial backfill, fills downtime gaps, and resumes wherever it stopped.
 */
async function sync(api: TempestRest, station: Station, signal: () => boolean) {
	const store = state.store!;
	const configured = config.backfillStart ? Date.parse(`${config.backfillStart}T00:00:00Z`) : NaN;
	const origin = Number.isFinite(configured) ? configured : (station.created ?? Date.UTC(2020, 3, 1));
	// Moving BACKFILL_START earlier restarts the walk.
	const knownOrigin = Number(store.getMeta('backfillOrigin') ?? Infinity);
	let cursor = origin < knownOrigin ? origin : Number(store.getMeta('backfillCursor') ?? origin);
	store.setMeta('backfillOrigin', String(Math.min(origin, knownOrigin)));

	while (!signal()) {
		const start = Math.max(origin, cursor - HOUR);
		const end = Math.min(start + WINDOW, Date.now());
		const rows = parseObservations(await api.observations(station.deviceId, { start, end }), station.elevation);
		if (signal()) return;
		ingest(rows);
		cursor = end;
		store.setMeta('backfillCursor', String(cursor));
		if (Date.now() - cursor < MINUTE) return;
		await new Promise((r) => setTimeout(r, Math.max(1000, config.backfillDelayMs)).unref());
	}
}

function onStream(e: StreamEvent) {
	const station = state.station!;
	if (e.type === 'obs') {
		const obs = parseObsSt(e.obs, station.elevation);
		if (obs) ingest([obs]);
	} else if (e.type === 'rapidWind') {
		emitWind(e.time, e.windAvg, e.windDir);
	} else if (e.type === 'rainStart') {
		bus.emit('rainStart', { time: e.time });
	} else {
		emitStrike(e.time, e.distance);
	}
}

function startStation(api: TempestRest, station: Station) {
	let stopped = false;
	state.stops.push(() => (stopped = true));
	state.stops.push(openStream(config.tempestToken!, station.deviceId, onStream));

	// REST fallback: only when the socket has been quiet for over two report intervals.
	every(MINUTE, 'observation poll', async () => {
		if (state.latest && Date.now() - state.latest.time < 150_000) return;
		ingest(parseObservations(await api.observations(station.deviceId), station.elevation));
	});
	every(15 * MINUTE, 'history sync', () => sync(api, station, () => stopped));
	every(20 * MINUTE, 'forecast', async () => {
		setForecast(parseForecast(await api.forecast(station.stationId)));
		state.store!.setMeta('forecast', JSON.stringify(state.forecast));
	});
}

async function startLive() {
	const store = (state.store = new Store(join(config.dataDir, 'wx.db'), config.timeZone));
	const api = new TempestRest(config.tempestToken!);

	// Serve the last known data immediately after a restart.
	state.latest = store.latestObs();
	const air = store.latestAir();
	if (air) state.air = { ...air, category: aqiCategory(air.aqi) };
	const cached = (key: string) => {
		const v = store.getMeta(key);
		return v ? JSON.parse(v) : null;
	};
	state.location = cached('publicLocation');
	state.forecast = cached('forecast');

	updateLocation(null);
	let stopped = false;
	state.stops.push(() => (stopped = true));
	let retries = 0;
	const connect = async () => {
		try {
			const station = parseStations(await api.stations(), config.tempestStationId);
			if (stopped) return;
			state.station = station;
			updateLocation(station);
			startStation(api, station);
		} catch (e) {
			if (stopped) return;
			warn('station setup', e);
			const auth = e instanceof HttpError && (e.status === 401 || e.status === 403);
			const delay = auth ? HOUR : Math.min(10 * MINUTE, 5000 * 2 ** retries++);
			const timer = setTimeout(connect, delay).unref();
			state.stops.push(() => clearTimeout(timer));
		}
	};
	void connect();

	every(2 * MINUTE, 'nws alerts', async () => {
		// The offset point, so the true position is never sent to a third party.
		if (!state.location) return;
		try {
			setAlerts(await fetchAlerts(state.location.lat, state.location.lon, config.nwsUserAgent));
		} catch (e) {
			// Keep recent alerts through a brief outage; unexpired ones age out on their own.
			if (Date.now() - state.alertsFetched > 6 * HOUR) setAlerts([]);
			throw e;
		}
	});

	const { purpleAirKey: key, purpleAirSensor: sensor } = config;
	if (key && sensor !== null)
		every(10 * MINUTE, 'purpleair', async () => {
			const reading = await fetchAir(key, sensor);
			if (reading) setAir(reading);
		});

	// Nightly backup in the 03:00 local hour, plus a re-read of the last week for late uploads.
	every(15 * MINUTE, 'backup', async () => {
		const now = Date.now();
		const today = dateLabel(now, config.timeZone);
		if (localHour(now, config.timeZone) < 3 || store.getMeta('lastBackup') === today) return;
		await store.backup(join(config.dataDir, 'backups'), now);
		store.setMeta('lastBackup', today);
		const cursor = Number(store.getMeta('backfillCursor') ?? 0);
		if (cursor > now - DAY) store.setMeta('backfillCursor', String(now - 7 * DAY));
	});
}

export function startCollector(): Promise<void> {
	return (state.started ??= (async () => {
		if (config.mock) startMock();
		else await startLive();
	})().catch((e) => {
		state.started = null;
		throw e;
	}));
}

/** For tests and shutdown. */
export function stopCollector() {
	for (const stop of state.stops.splice(0)) stop();
	state.store?.close();
	Object.assign(state, {
		store: null, station: null, latest: null, forecast: null, air: null, alerts: [],
		alertsFetched: 0, location: null, liveStrikes: [], started: null
	});
}
