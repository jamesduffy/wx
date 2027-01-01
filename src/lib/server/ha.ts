// Home Assistant as the data source: a live state cache sampled once a minute, events derived from
// state changes, forecasts from the weather entity, and history from recorder statistics.
import type { AirQuality, Forecast } from '../types';
import { aqiCategory, pm25ToAqi } from './aqi';
import { config } from './config';
import type { Obs, StatRow, Store } from './db';
import { connectHa, type HaSession, type StatisticRow } from './ha-client';
import { FIELDS, mapEntities, stateValue, toBase, type Field, type HaState, type Mapping } from './ha-map';
import { warn } from './http';
import { dewPoint, feelsLike, seaLevelPressure } from './meteo';
import { parseForecast } from './tempest';
import { dayStart, localHour } from './time';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Short-term (5-minute) statistics are purged with the recorder, after 10 days by default. */
const RECENT_LIMIT = 9 * DAY;
/** A station that has reported nothing for this long is not giving current readings. */
const STALE_AFTER = 10 * MINUTE;
/** Fields only the weather station's own sensors report, so their timestamps say when it was heard. */
const SENSOR_FIELDS: readonly Field[] = ['airTemp', 'humidity', 'pressure', 'stationPressure', 'windAvg', 'windGust',
	'windLull', 'windDir', 'rapidSpeed', 'rapidDir', 'uv', 'solarRadiation', 'illuminance', 'battery', 'rssi'];

/** When an entity last heard from its source. */
function reportedAt(state: HaState): number | null {
	const times = [state.last_reported, state.last_updated].map((t) => Date.parse(t ?? '')).filter(Number.isFinite);
	return times.length ? Math.max(...times) : null;
}

/**
 * Turns `twice_daily` entries (a day and a night per date) into daily ones: the day gives the high
 * and the sky, the night that follows it the low.
 */
export function mergeTwiceDaily(entries: Record<string, any>[], timeZone: string): Record<string, any>[] {
	const days = new Map<number, { day?: Record<string, any>; night?: Record<string, any> }>();
	for (const e of entries) {
		const at = Date.parse(e.datetime);
		if (!Number.isFinite(at)) continue;
		const isDay = typeof e.is_daytime === 'boolean' ? e.is_daytime : localHour(at, timeZone) >= 5 && localHour(at, timeZone) < 17;
		const key = dayStart(at, timeZone);
		const slot = days.get(key) ?? {};
		// A later night on the same date replaces one that began after midnight.
		slot[isDay ? 'day' : 'night'] = e;
		days.set(key, slot);
	}
	return [...days.values()].flatMap(({ day, night }) => {
		if (!day) return [];
		const chances = [day.precipitation_probability, night?.precipitation_probability].filter((v) => typeof v === 'number');
		return [{
			...day,
			templow: day.templow ?? night?.temperature,
			precipitation_probability: chances.length ? Math.max(...chances) : null
		}];
	});
}

/** Values Home Assistant states directly, preferred over ones computed from stored rows. */
export interface Extras {
	rainRate?: number;
	rainToday?: number;
	rainYesterday?: number;
	strikesLastHour?: number;
	lastStrikeTime?: number;
	lastStrikeDistance?: number;
}

export interface HaSink {
	observe(obs: Obs, extras: Extras): void;
	wind(time: number, speed: number, direction: number): void;
	strike(time: number, distance: number): void;
	rainStart(time: number): void;
	forecast(forecast: Forecast): void;
	air(reading: AirQuality): void;
	status(rssi: number | null, voltage: number | null): void;
}

const ICONS: Record<string, string> = {
	sunny: 'clear-day', 'clear-night': 'clear-night', partlycloudy: 'partly-cloudy-day', cloudy: 'cloudy',
	exceptional: 'cloudy', fog: 'foggy', rainy: 'rainy', pouring: 'rainy', lightning: 'thunderstorm',
	'lightning-rainy': 'thunderstorm', snowy: 'snow', 'snowy-rainy': 'sleet', hail: 'sleet',
	windy: 'windy', 'windy-variant': 'windy'
};

/** Maps `weather.get_forecasts` output, in the weather entity's units, onto the forecast contract. */
export function parseHaForecast(
	daily: Record<string, any>[], hourly: Record<string, any>[], weather: HaState, timeZone: string, now = Date.now()
): Forecast {
	const { temperature_unit: tu, wind_speed_unit: wu, attribution } = weather.attributes;
	const temp = (v: unknown) => (typeof v === 'number' ? (toBase(v, 'temp', tu) ?? undefined) : undefined);
	const speed = (v: unknown) => (typeof v === 'number' ? (toBase(v, 'speed', wu) ?? undefined) : undefined);
	const forecast = parseForecast({
		current_conditions: ICONS[weather.state] ? { icon: ICONS[weather.state] } : undefined,
		forecast: {
			daily: daily.map((d) => ({
				day_start_local: dayStart(Date.parse(d.datetime), timeZone) / 1000,
				icon: ICONS[d.condition], air_temp_high: temp(d.temperature), air_temp_low: temp(d.templow),
				precip_probability: d.precipitation_probability
			})),
			hourly: hourly.map((h) => ({
				time: Date.parse(h.datetime) / 1000, icon: ICONS[h.condition], air_temperature: temp(h.temperature),
				precip_probability: h.precipitation_probability, wind_avg: speed(h.wind_speed),
				wind_direction: typeof h.wind_bearing === 'number' ? h.wind_bearing : undefined
			}))
		}
	}, now);
	return typeof attribution === 'string' ? { ...forecast, attribution } : forecast;
}

const STAT_FIELDS = ['airTemp', 'humidity', 'pressure', 'stationPressure', 'windAvg', 'windGust', 'windDir',
	'rainMinute', 'rainToday', 'uv', 'solarRadiation', 'strikeCount'] as const satisfies readonly Field[];
type StatField = (typeof STAT_FIELDS)[number];

interface Period { min: number; mean: number; max: number; change: number | null }
type Series = Record<StatField, Map<number, Period>>;

/** Merges each field's candidates period by period, first candidate first, in base units. */
export function seriesFrom(
	result: Record<string, StatisticRow[]>, mapping: Mapping, units: Map<string, unknown>
): Series {
	const out = {} as Series;
	for (const field of STAT_FIELDS) {
		const series = (out[field] = new Map<number, Period>());
		const { kind } = FIELDS[field];
		for (const id of mapping[field])
			for (const row of result[id] ?? []) {
				if (series.has(row.start)) continue;
				const convert = (v: number | null | undefined) => (v == null ? null : toBase(v, kind, units.get(id)));
				const mean = convert(row.mean);
				const change = convert(row.change);
				// Totals (rain, strikes) have no mean; only the change over the period counts.
				if (mean === null && change === null) continue;
				series.set(row.start, {
					mean: mean ?? 0,
					min: convert(row.min) ?? mean ?? 0,
					max: convert(row.max) ?? mean ?? 0,
					change: change === null || change < 0 ? null : change
				});
			}
	}
	return out;
}

/** Rain in each period: from the per-minute counter, else from growth of the daily total. */
function rainByPeriod(s: Series, timeZone: string): Map<number, number> {
	const rain = new Map<number, number>();
	for (const [t, p] of s.rainMinute) if (p.change !== null) rain.set(t, p.change);
	let previous: { day: number; total: number } | null = null;
	for (const [t, p] of [...s.rainToday].sort((a, b) => a[0] - b[0])) {
		const day = dayStart(t, timeZone);
		// The first period seen part-way through a day has no baseline, so it is left out.
		const known: boolean = !!previous || t === day;
		const before: number = previous && previous.day === day ? previous.total : 0;
		if (known && !rain.has(t)) rain.set(t, Math.max(0, p.max - before));
		previous = { day, total: p.max };
	}
	return rain;
}

const pressureOf = (s: Series, t: number, elevation: number | null): Period | null => {
	const sea = s.pressure.get(t);
	if (sea) return sea;
	const station = s.stationPressure.get(t);
	if (!station || elevation === null) return null;
	const up = (v: number) => seaLevelPressure(v, elevation);
	return { min: up(station.min), mean: up(station.mean), max: up(station.max), change: null };
};

export function hourlyStats(s: Series, elevation: number | null, timeZone: string): StatRow[] {
	const out: StatRow[] = [];
	const put = (metric: StatRow['metric'], time: number, p: { min: number; mean: number; max: number }) =>
		out.push({ metric, time, min: p.min, mean: p.mean, max: p.max });
	for (const [field, metric] of [['airTemp', 'airTemp'], ['humidity', 'humidity'], ['windAvg', 'windAvg'],
		['windGust', 'windGust'], ['uv', 'uv'], ['solarRadiation', 'solarRadiation']] as const)
		for (const [t, p] of s[field]) put(metric, t, p);
	for (const t of new Set([...s.pressure.keys(), ...s.stationPressure.keys()])) {
		const p = pressureOf(s, t, elevation);
		if (p) put('pressure', t, p);
	}
	for (const [t, temp] of s.airTemp) {
		const rh = s.humidity.get(t);
		if (!rh) continue;
		const dew = dewPoint(temp.mean, rh.mean);
		put('dewPoint', t, { min: dew, mean: dew, max: dew });
		const wind = s.windAvg.get(t);
		if (!wind) continue;
		const feels = feelsLike(temp.mean, rh.mean, wind.mean);
		put('feelsLike', t, { min: feels, mean: feels, max: feels });
	}
	for (const [t, total] of rainByPeriod(s, timeZone)) put('rain', t, { min: total, mean: total, max: total });
	for (const [t, p] of s.strikeCount) if (p.change !== null) put('strikes', t, { min: p.change, mean: p.change, max: p.change });
	return out;
}

/** 5-minute statistics as observation rows, for the last day's charts and recent rain totals. */
export function recentRows(s: Series, elevation: number | null, timeZone: string): Obs[] {
	const rain = rainByPeriod(s, timeZone);
	return [...s.airTemp].map(([time, temp]) => {
		const humidity = s.humidity.get(time)?.mean ?? null;
		const wind = s.windAvg.get(time)?.mean ?? null;
		return {
			time,
			airTemp: temp.mean,
			humidity,
			dewPoint: humidity === null ? null : dewPoint(temp.mean, humidity),
			feelsLike: humidity === null || wind === null ? null : feelsLike(temp.mean, humidity, wind),
			pressure: pressureOf(s, time, elevation)?.mean ?? null,
			stationPressure: s.stationPressure.get(time)?.mean ?? null,
			windLull: null,
			windAvg: wind,
			windGust: s.windGust.get(time)?.max ?? null,
			windDir: s.windDir.get(time)?.mean ?? null,
			rain: rain.get(time) ?? null,
			uv: s.uv.get(time)?.mean ?? null,
			solarRadiation: s.solarRadiation.get(time)?.mean ?? null,
			illuminance: null,
			strikes: s.strikeCount.get(time)?.change ?? null,
			strikeDistance: null,
			battery: null,
			intervalMin: 5
		};
	});
}

async function syncStatistics(
	session: HaSession, store: Store, mapping: Mapping, units: Map<string, unknown>,
	elevation: number | null, stopped: () => boolean, lastHeard: () => number | null
) {
	const ids = [...new Set(STAT_FIELDS.flatMap((f) => mapping[f]))];
	if (!ids.length) return;
	const now = Date.now();
	const fetch = async (start: number, end: number, period: 'hour' | '5minute') =>
		seriesFrom(await session.statistics(ids, start, end, period), mapping, units);

	const recentFrom = Math.max(now - RECENT_LIMIT, Number(store.getMeta('haRecent') ?? now - 2 * DAY) - 10 * MINUTE);
	const recent = await fetch(recentFrom, now, '5minute');
	if (stopped()) return;
	// The recorder repeats an unchanged value for ever; those periods are not observations.
	const until = lastHeard() ?? now;
	store.insertObs(recentRows(recent, elevation, store.timeZone).filter((r) => r.time <= until));
	store.setMeta('haRecent', String(now));

	const importHours = async (start: number, end: number) => {
		const series = await fetch(start, end, 'hour');
		if (!stopped()) store.insertStats(hourlyStats(series, elevation, store.timeZone).filter((r) => r.time + HOUR <= now));
	};
	// The newest days first: a long walk from the beginning should not delay today's figures.
	await importHours(dayStart(now - 2 * DAY, store.timeZone), now);
	if (stopped()) return;

	// Remapped entities (a sensor enabled later, say) restart the long-term walk.
	const signature = `${ids.join(',')}|${config.backfillStart ?? ''}`;
	const configured = config.backfillStart ? Date.parse(`${config.backfillStart}T00:00:00Z`) : NaN;
	const origin = Number.isFinite(configured) ? configured : Date.UTC(2020, 3, 1);
	let cursor = store.getMeta('haIds') === signature ? Number(store.getMeta('haCursor') ?? origin) : origin;
	store.setMeta('haIds', signature);
	while (!stopped()) {
		// Overlap by a day so the daily rain total has a baseline and late statistics are picked up.
		const start = Math.max(origin, cursor - DAY);
		const end = Math.min(start + 31 * DAY, now);
		await importHours(start, end);
		if (stopped()) return;
		cursor = end;
		store.setMeta('haCursor', String(cursor));
		if (cursor >= now) return;
		await new Promise((r) => setTimeout(r, 50).unref());
	}
}

export function startHa(url: string, token: string, store: Store, sink: HaSink): () => void {
	const states = new Map<string, HaState>();
	let mapping: Mapping | null = null;
	let session: HaSession | null = null;
	let generation = 0;
	// Accumulated from state changes between samples.
	let rainPending = 0;
	let strikesPending = 0;
	let lastDaily: { day: number; total: number } | null = null;
	let lastWetAt = 0;
	let lastStrikeSeen: number | null = null;
	let lastWindAt = 0;
	let sampled = 0;
	let stopped = false;
	const logged = new Set<string>();

	const read = (field: Field): number | null => {
		if (!mapping) return null;
		for (const id of mapping[field]) {
			const value = stateValue(states.get(id), FIELDS[field].kind);
			if (value !== null) return value;
		}
		return null;
	};
	const is = (field: Field, entityId: string) => mapping?.[field].includes(entityId) ?? false;

	const wet = (now: number) => {
		if (now - lastWetAt > 10 * MINUTE) sink.rainStart(now);
		lastWetAt = now;
	};

	const sample = () => {
		if (!mapping || !session) return;
		const now = Date.now();
		// The observation is as old as the newest thing the station said, not as old as this check.
		const heard = lastHeard() ?? now;
		const time = heard - (heard % MINUTE);
		if (time <= sampled) return;
		// An old reading is recorded once, under its true time, unless something as new is stored.
		if (now - heard > STALE_AFTER) {
			if (!logged.has('stale')) console.warn(`[wx] Home Assistant station sensors last reported ${new Date(heard).toISOString()}: station is offline`);
			logged.add('stale');
			if ((store.latestObs()?.time ?? 0) >= time) return;
		} else logged.delete('stale');
		const airTemp = read('airTemp');
		const humidity = read('humidity');
		const stationPressure = read('stationPressure');
		const elevation = config.stationElevation;
		const pressure = read('pressure')
			?? (stationPressure !== null && elevation !== null ? seaLevelPressure(stationPressure, elevation) : null);
		// Without a temperature there is no reading to show: the station is offline.
		if (airTemp === null) return;
		sampled = time;

		const windAvg = read('windAvg');
		const rainRate = read('rainRate');
		const rainToday = read('rainToday');
		let rain: number | null = null;
		if (read('rainMinute') !== null) rain = rainPending;
		else if (rainToday !== null) {
			const day = dayStart(now, config.timeZone);
			if (lastDaily) rain = Math.max(0, rainToday - (lastDaily.day === day ? lastDaily.total : 0));
			lastDaily = { day, total: rainToday };
		} else if (rainRate !== null) rain = rainRate / 60;
		const counted = mapping.strikeCount.length ? read('strikeCount') !== null : mapping.strikeTime.length > 0;
		const strikes = counted ? strikesPending : null;
		rainPending = 0;
		strikesPending = 0;

		const extras: Extras = {};
		const extra = (key: keyof Extras, value: number | null) => value !== null && (extras[key] = value);
		extra('rainRate', rainRate);
		extra('rainToday', rainToday);
		extra('rainYesterday', read('rainYesterday'));
		extra('strikesLastHour', read('strikesLastHour'));
		extra('lastStrikeTime', read('strikeTime'));
		extra('lastStrikeDistance', read('strikeDistance'));

		sink.status(read('rssi'), read('battery'));
		sink.observe({
			time, airTemp, humidity, pressure, stationPressure, windAvg,
			dewPoint: airTemp === null || humidity === null ? null : dewPoint(airTemp, humidity),
			feelsLike: airTemp === null || humidity === null || windAvg === null ? null : feelsLike(airTemp, humidity, windAvg),
			windLull: read('windLull'), windGust: read('windGust'), windDir: read('windDir'),
			rain, uv: read('uv'), solarRadiation: read('solarRadiation'), illuminance: read('illuminance'),
			strikes, strikeDistance: strikes ? read('strikeDistance') : null,
			battery: read('battery'), intervalMin: 1
		}, extras);
	};

	/** Newest report among the station sensors that currently have a value; null without timestamps. */
	const newestOf = (fields: readonly Field[]): number | null => {
		let newest: number | null = null;
		for (const field of fields)
			for (const id of mapping?.[field] ?? []) {
				const entity = states.get(id);
				if (!entity || stateValue(entity, FIELDS[field].kind) === null) continue;
				const at = reportedAt(entity);
				if (at !== null) newest = Math.max(newest ?? 0, Math.min(at, Date.now()));
			}
		return newest;
	};
	const lastHeard = () => newestOf(SENSOR_FIELDS);

	const air = () => {
		const pm25 = read('pm25');
		if (pm25 === null) return;
		const aqi = Math.round(read('aqi') ?? pm25ToAqi(pm25));
		sink.air({ time: newestOf(['pm25', 'aqi']) ?? Date.now(), aqi, pm25: Math.round(pm25 * 10) / 10, category: aqiCategory(aqi) });
	};

	const changed = (id: string, next: HaState | null) => {
		const before = states.get(id);
		if (next) states.set(id, next);
		else states.delete(id);
		if (!mapping || !next) return;
		const now = Date.now();

		// The integration re-stamps `last_reset` on every non-zero report, so equal amounts in
		// consecutive minutes still arrive as separate changes.
		const report = (field: 'rainMinute' | 'strikeCount') => {
			if (!is(field, id) || (before?.state === next.state && before?.attributes.last_reset === next.attributes.last_reset)) return 0;
			return stateValue(next, FIELDS[field].kind) ?? 0;
		};
		const rain = report('rainMinute');
		if (rain > 0) {
			rainPending += rain;
			wet(now);
		}
		if (is('rainRate', id) && (stateValue(next, 'rate') ?? 0) > 0) wet(now);
		strikesPending += report('strikeCount');

		if (is('strikeTime', id)) {
			const at = stateValue(next, 'time');
			// A restored or re-reported older strike is not a new one.
			if (at !== null && at > (lastStrikeSeen ?? 0)) {
				lastStrikeSeen = at;
				if (now - at < 10 * MINUTE) {
					const distance = read('strikeDistance');
					if (distance !== null) sink.strike(at, distance);
					if (!mapping.strikeCount.length) strikesPending++;
				}
			}
		}
		if ((is('rapidSpeed', id) || is('rapidDir', id)) && now - lastWindAt >= 2000) {
			const speed = read('rapidSpeed');
			const direction = read('rapidDir');
			if (speed !== null && direction !== null) {
				lastWindAt = now;
				sink.wind(now, speed, direction);
			}
		}
		if (is('pm25', id) || is('aqi', id)) air();
	};

	const weatherEntity = (platforms: Map<string, string>) => {
		const all = [...states.keys()].filter((id) => id.startsWith('weather.')).sort();
		return config.haWeatherEntity
			?? all.find((id) => platforms.get(id)?.startsWith('weatherflow'))
			?? all[0] ?? null;
	};

	let platforms = new Map<string, string>();
	let forecastDue = 0;
	const once = (message: string) => {
		if (logged.has(message)) return;
		logged.add(message);
		console.warn(`[wx] ${message}`);
	};
	const refreshForecast = async () => {
		if (!session || !mapping || Date.now() < forecastDue) return;
		// Soon again after a failure, such as the weather entity still loading.
		forecastDue = Date.now() + MINUTE;
		const weather = weatherEntity(platforms);
		const state = weather ? states.get(weather) : undefined;
		if (!weather || !state || state.state === 'unavailable') {
			once(`no forecast: ${weather ? `${weather} is ${state ? 'unavailable' : 'not found'}` : 'no weather entity (set HA_WEATHER_ENTITY)'}`);
			return;
		}
		const current = session;
		const errors: string[] = [];
		const fetch = async (type: 'daily' | 'twice_daily' | 'hourly') => {
			try {
				return await current.forecast(weather, type);
			} catch (e) {
				errors.push(`${type}: ${e instanceof Error ? e.message : 'failed'}`);
				return [];
			}
		};
		let daily = await fetch('daily');
		if (!daily.length) daily = mergeTwiceDaily(await fetch('twice_daily'), config.timeZone);
		const hourly = await fetch('hourly');
		let forecast: Forecast;
		try {
			forecast = parseHaForecast(daily, hourly, state, config.timeZone);
		} catch (e) {
			const reason = e instanceof Error ? e.message : 'failed';
			throw new Error(`rejected from ${weather}: ${[reason, ...errors].join('; ')}`);
		}
		const absent = [!forecast.hourly.length && 'hourly', !forecast.daily.length && 'daily'].filter(Boolean);
		if (absent.length) once(`forecast from ${weather} has no usable ${absent.join(' or ')} entries ${errors.join('; ')}`.trim());
		sink.forecast(forecast);
		forecastDue = Date.now() + (absent.length ? 5 : 20) * MINUTE;
	};
	const refreshHistory = async () => {
		if (!session || !mapping) return;
		const current = generation;
		const units = new Map([...states].map(([id, s]) => [id, s.attributes.unit_of_measurement]));
		await syncStatistics(session, store, mapping, units, config.stationElevation, () => stopped || current !== generation, lastHeard);
	};

	/** Never overlaps itself; errors are logged, not thrown. */
	const running = new Set<string>();
	const run = async (label: string, task: () => Promise<void>) => {
		if (running.has(label)) return;
		running.add(label);
		try {
			await task();
		} catch (e) {
			warn(label, e);
		} finally {
			running.delete(label);
		}
	};

	const ready = async (next: HaSession) => {
		const current = ++generation;
		session = next;
		// Subscribe first so nothing is missed; newer changes win over the snapshot.
		const early = new Set<string>();
		await next.subscribeStates((id, state) => {
			early.add(id);
			changed(id, state);
		});
		const [all, registry] = [await next.states(), await next.registry()];
		if (current !== generation) return;
		for (const s of all) if (!early.has(s.entity_id)) states.set(s.entity_id, s);
		mapping = mapEntities(registry, config.haEntities, config.tempestSerial, config.tempestStationId);
		platforms = new Map(registry.map((e) => [e.entity_id, e.platform]));
		const weather = weatherEntity(platforms);
		forecastDue = 0;

		const mapped = (Object.keys(FIELDS) as Field[]).filter((f) => mapping![f].length);
		const missing = (Object.keys(FIELDS) as Field[]).filter((f) => !mapping![f].length);
		const summary = mapped.map((f) => `${f}=${mapping![f].join('|')}`).join(', ');
		if (!logged.has(summary + weather)) {
			logged.add(summary + weather);
			console.log(`[wx] Home Assistant entities: ${summary || 'none'}; weather=${weather ?? 'none'}`);
			console.log(`[wx] no entity for: ${missing.join(', ') || 'nothing'} (override with HA_ENTITY_*)`);
			if (!mapping.pressure.length && config.stationElevation === null)
				console.warn('[wx] no sea-level pressure entity and STATION_ELEVATION is not set: pressure is not shown');
		}

		// First picture straight away: what was last reported, without counting it as news.
		lastStrikeSeen = read('strikeTime');
		if ((read('rainMinute') ?? 0) > 0 || (read('rainRate') ?? 0) > 0) lastWetAt = Date.now();
		rainPending = read('rainMinute') ?? 0;
		strikesPending = 0;
		lastDaily = null;
		sample();
		air();
		void run('home assistant forecast', refreshForecast);
		void run('home assistant history', refreshHistory);
	};

	const timers = [
		setInterval(() => void run('home assistant sample', async () => sample()), 5000),
		setInterval(() => void run('home assistant forecast', refreshForecast), 5000),
		setInterval(() => void run('home assistant history', refreshHistory), HOUR),
		// PM2.5 that does not change raises no event, so re-read it to keep it current.
		setInterval(() => void run('home assistant air', async () => air()), 10 * MINUTE)
	];
	for (const t of timers) t.unref();

	// A setup that fails part-way is tried again while the same connection is still up.
	const setUp = (next: HaSession) => {
		const attempt = generation + 1;
		ready(next).catch((e) => {
			warn('home assistant setup', e);
			if (!stopped && generation === attempt) setTimeout(() => generation === attempt && setUp(next), MINUTE).unref();
		});
	};
	const disconnect = connectHa(url, token, setUp, () => {
		generation++;
		session = null;
		mapping = null;
		states.clear();
	});

	return () => {
		stopped = true;
		for (const t of timers) clearInterval(t);
		disconnect();
	};
}
