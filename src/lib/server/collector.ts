import { join } from 'node:path';
import type {
	AirQuality, Condition, Current, Forecast, PublicLocation, Snapshot, StationInfo, WeatherAlert
} from '../types';
import { aqiCategory } from './aqi';
import { bus } from './bus';
import { config } from './config';
import { Store, type Obs } from './db';
import { startHa, type Extras, type HaSink } from './ha';
import { HttpError, warn } from './http';
import { airDensity, dewPoint, feelsLike, wetBulb } from './meteo';
import { mockAir, mockAlerts, mockForecast, mockHistory, mockObs, mockWeather } from './mock';
import { newSecret, offsetLocation, PLACEHOLDER, PUBLIC_RADIUS_M } from './location';
import { fetchAlerts } from './nws';
import { fetchAir } from './purpleair';
import { round, roundCurrent, roundForecast } from './round';
import { sunMoon, sunTimes } from './sunmoon';
import { openUdp, type UdpMessage } from './udp';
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
	local: LocalState;
	extras: Extras;
	stops: (() => void)[];
	started: Promise<void> | null;
}

/** What has been learned from the local network. Never published except signal and firmware. */
interface LocalState {
	elevation: number | null;
	serial: string | null;
	lastObs: number; // wall-clock times of the last broadcast of each kind
	lastWind: number;
	status: { at: number; rssi: number | null; voltage: number | null; firmware: string | null } | null;
	lastRainStart: number;
}

const noLocal = (): LocalState => ({ elevation: null, serial: null, lastObs: 0, lastWind: 0, status: null, lastRainStart: 0 });

// Kept on globalThis so dev-server module reloads don't start a second collector.
const globals = globalThis as typeof globalThis & { __wxCollector?: State };
const state: State = (globals.__wxCollector ??= {
	store: null, station: null, latest: null, forecast: null, air: null, alerts: [], alertsFetched: 0,
	location: null, liveStrikes: [], local: noLocal(), extras: {}, stops: [], started: null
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
 * The published reading. A value missing from `obs` is the last one the sensor reported, or null
 * if there is none recent enough; without an air temperature there is no reading at all.
 * Derived values use sea-level pressure only, so station pressure (and so elevation) stays private.
 */
export function currentFrom(obs: Obs, store: Store, extras: Extras = state.extras): Current | null {
	const tz = store.timeZone;
	const today = dayStart(obs.time, tz);
	const value = (column: keyof Obs, maxAge = OTHER_FILL): number | null =>
		obs[column] ?? store.recent(column, obs.time, maxAge)?.value ?? null;

	const temp = value('airTemp', CORE_FILL);
	if (temp === null) return null;
	const humidity = value('humidity', CORE_FILL);
	const pressure = value('pressure', CORE_FILL);
	const windAvg = value('windAvg');
	const rain = obs.rain !== null
		? { value: obs.rain, intervalMin: obs.intervalMin || 1 }
		: store.recent('rain', obs.time, CORE_FILL);

	const before = pressure === null ? null : store.pressureNear(obs.time - 3 * HOUR);
	const change = pressure === null || before === null ? 0 : pressure - before;
	// Rounded inputs, so derived values are functions of published numbers only.
	const t = round(temp);
	const rh = humidity === null ? null : round(humidity, 0);
	const p = pressure === null ? null : round(pressure);
	const wet = rh === null || p === null ? null : wetBulb(t, rh, p);
	const now = Date.now();
	state.liveStrikes = state.liveStrikes.filter((s) => s.time > now - HOUR);
	const stored = store.lastStrike();
	const live = state.liveStrikes.at(-1);
	const strike = live && (!stored || live.time > stored.time) ? live : stored;
	const counted = store.total('strikes', now - HOUR, now + MINUTE);
	return roundCurrent({
		time: obs.time,
		airTemp: t,
		feelsLike: rh === null || windAvg === null ? null : feelsLike(t, rh, windAvg),
		humidity: rh,
		dewPoint: rh === null ? null : dewPoint(t, rh),
		wetBulb: wet,
		deltaT: wet === null ? null : t - round(wet),
		airDensity: p === null ? null : airDensity(t, p),
		pressure: p,
		pressureTrend: p === null ? null : change > 1 ? 'rising' : change < -1 ? 'falling' : 'steady',
		windAvg,
		windGust: value('windGust'),
		windLull: value('windLull'),
		windDir: value('windDir'),
		rainRate: extras.rainRate ?? (rain === null ? null : (rain.value * 60) / rain.intervalMin),
		rainToday: extras.rainToday ?? store.total('rain', today, addDays(today, 1, tz)),
		rainYesterday: extras.rainYesterday ?? store.total('rain', addDays(today, -1, tz), today),
		uv: value('uv'),
		solarRadiation: value('solarRadiation'),
		illuminance: value('illuminance'),
		strikesLastHour: extras.strikesLastHour
			?? (counted === null && !state.liveStrikes.length ? null : Math.max(counted ?? 0, state.liveStrikes.length)),
		lastStrikeTime: extras.lastStrikeTime ?? strike?.time ?? null,
		lastStrikeDistance: extras.lastStrikeDistance ?? strike?.distance ?? null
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
	const status = state.local.status && Date.now() - state.local.status.at < 10 * MINUTE ? state.local.status : null;
	const battery = obs?.battery ?? status?.voltage ?? null;
	return {
		online: !!obs && Date.now() - obs.time < 10 * MINUTE,
		lastObservation: obs?.time ?? null,
		batteryVolts: battery === null ? null : round(battery, 2),
		signalRssi: status?.rssi ?? null, // only the local broadcasts carry it
		firmware: config.mock ? 'mock' : (status?.firmware ?? state.station?.firmware ?? null),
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

/** The same strike can arrive over both sources; it is counted once. */
function emitStrike(time: number, distance: number) {
	const strike = { time, distance: round(distance) };
	if (state.liveStrikes.some((s) => s.time === strike.time && s.distance === strike.distance)) return;
	state.liveStrikes.push(strike);
	bus.emit('strike', strike);
}

function emitRainStart(time: number) {
	if (Math.abs(time - state.local.lastRainStart) < 5 * MINUTE) return;
	state.local.lastRainStart = time;
	bus.emit('rainStart', { time });
}

const elevation = () => config.stationElevation ?? state.station?.elevation ?? state.local.elevation;

function onLocal(m: UdpMessage) {
	if (m.type === 'hubStatus') return;
	const local = state.local;
	let serial = config.tempestSerial ?? state.station?.serial ?? local.serial;
	// With nothing configured, stay with the first Tempest sensor heard.
	if (!serial && m.serial.startsWith('ST-')) serial = local.serial = m.serial;
	if (m.serial !== serial) return;

	if (m.type === 'obs') {
		local.lastObs = Date.now();
		ingest(m.obs.map((o) => parseObsSt(o, elevation())).filter((o): o is Obs => o !== null));
	} else if (m.type === 'rapidWind') {
		local.lastWind = Date.now();
		emitWind(m.time, m.windAvg, m.windDir);
	} else if (m.type === 'rainStart') {
		emitRainStart(m.time);
	} else if (m.type === 'strike') {
		emitStrike(m.time, m.distance);
	} else {
		local.status = { at: Date.now(), rssi: m.rssi, voltage: m.voltage, firmware: m.firmware };
	}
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
		const rows = parseObservations(await api.observations(station.deviceId, { start, end }), elevation());
		if (signal()) return;
		ingest(rows);
		cursor = end;
		store.setMeta('backfillCursor', String(cursor));
		if (Date.now() - cursor < MINUTE) return;
		await new Promise((r) => setTimeout(r, Math.max(1000, config.backfillDelayMs)).unref());
	}
}

function onStream(e: StreamEvent) {
	const now = Date.now();
	if (e.type === 'obs') {
		// In auto mode the cloud only fills in while the local broadcasts are quiet.
		if (config.tempestSource === 'auto' && now - state.local.lastObs < 150_000) return;
		const obs = parseObsSt(e.obs, elevation());
		if (obs) ingest([obs]);
	} else if (e.type === 'rapidWind') {
		if (config.tempestSource === 'auto' && now - state.local.lastWind < 30_000) return;
		emitWind(e.time, e.windAvg, e.windDir);
	} else if (e.type === 'rainStart') {
		emitRainStart(e.time);
	} else {
		emitStrike(e.time, e.distance);
	}
}

function startStation(api: TempestRest, station: Station) {
	let stopped = false;
	state.stops.push(() => (stopped = true));
	// With TEMPEST_SOURCE=local the cloud supplies only history and the forecast.
	if (config.tempestSource !== 'local') {
		state.stops.push(openStream(config.tempestToken!, station.deviceId, onStream));

		// REST fallback: only when nothing has arrived for over two report intervals.
		every(MINUTE, 'observation poll', async () => {
			if (state.latest && Date.now() - state.latest.time < 150_000) return;
			ingest(parseObservations(await api.observations(station.deviceId), elevation()));
		});
	}
	every(15 * MINUTE, 'history sync', () => sync(api, station, () => stopped));
	every(20 * MINUTE, 'forecast', async () => {
		setForecast(parseForecast(await api.forecast(station.stationId)));
		state.store!.setMeta('forecast', JSON.stringify(state.forecast));
	});
}

/** Station metadata and everything that needs it, retried until it succeeds. */
function startCloud(api: TempestRest) {
	let stopped = false;
	state.stops.push(() => (stopped = true));
	let retries = 0;
	const connect = async () => {
		try {
			const station = parseStations(await api.stations(), config.tempestStationId);
			if (stopped) return;
			state.station = station;
			// Remembered so local readings still work if the internet is down after a restart.
			state.store!.setMeta('device', JSON.stringify({ elevation: station.elevation, serial: station.serial }));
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
}

const haSink: HaSink = {
	observe(obs, extras) {
		state.extras = extras;
		ingest([obs]);
	},
	wind: emitWind,
	strike: emitStrike,
	rainStart: emitRainStart,
	forecast(forecast) {
		setForecast(forecast);
		state.store!.setMeta('forecast', JSON.stringify(forecast));
	},
	air: setAir,
	status(rssi, voltage) {
		state.local.status = { at: Date.now(), rssi, voltage, firmware: null };
	}
};

async function startLive() {
	const store = (state.store = new Store(join(config.dataDir, 'wx.db'), config.timeZone));
	const ha = config.tempestSource === 'ha';
	// Home Assistant mode never talks to the Tempest cloud or listens for broadcasts.
	const token = ha ? null : config.tempestToken;

	// Serve the last known data immediately after a restart.
	state.latest = store.latestObs();
	const air = store.latestAir();
	if (air) state.air = { ...air, category: aqiCategory(air.aqi) };
	const cached = (key: string) => {
		const v = store.getMeta(key);
		return v ? JSON.parse(v) : null;
	};
	state.location = cached('publicLocation');
	// Without a token there is no way to refresh a forecast, so an old one is not shown.
	state.forecast = token || ha ? cached('forecast') : null;
	if (token) Object.assign(state.local, cached('device'));

	updateLocation(null);
	// Without a token, `auto` has nothing to fall back to and behaves as `local`.
	if (ha) {
		if (config.haUrl && config.haToken) {
			try {
				state.stops.push(startHa(config.haUrl, config.haToken, store, haSink));
			} catch {
				console.warn('[wx] HA_URL is not a valid URL: no Home Assistant data');
			}
		} else console.warn('[wx] TEMPEST_SOURCE=ha needs HA_URL and HA_TOKEN: no data until both are set');
	} else if (config.tempestSource !== 'cloud') {
		if (!token && config.stationElevation === null)
			console.warn('[wx] STATION_ELEVATION is not set: pressure is not shown until it is');
		state.stops.push(openUdp(config.udpPort, onLocal, config.tempestHubIp));
	}
	if (token) startCloud(new TempestRest(token));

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
	// Home Assistant air quality entities, when named, replace PurpleAir.
	const haAir = ha && (config.haEntities.PM25 || config.haEntities.AQI);
	if (haAir && !config.haEntities.PM25) console.warn('[wx] HA_ENTITY_AQI also needs HA_ENTITY_PM25');
	if (!haAir && key && sensor !== null)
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
		alertsFetched: 0, location: null, liveStrikes: [], local: noLocal(), extras: {}, started: null
	});
}
