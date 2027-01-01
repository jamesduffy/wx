import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { bus } from './bus';
import { getSnapshot, getStationInfo, getStore, startCollector, stopCollector } from './collector';
import { config } from './config';
import { Store, type Obs } from './db';
import { hourlyStats, mergeTwiceDaily, parseHaForecast, seriesFrom } from './ha';
import { socketUrl } from './ha-client';
import { mapEntities, stateValue, toBase, type HaState, type RegistryEntry } from './ha-map';

const HOUR = 3_600_000;
const TZ = 'America/Los_Angeles';
const thisHour = Date.now() - (Date.now() % HOUR);

const reg = (entity_id: string, platform: string, unique_id: string, disabled_by: string | null = null): RegistryEntry =>
	({ entity_id, platform, unique_id, disabled_by });
const local = (name: string, key: string) => reg(`sensor.st_${name}`, 'weatherflow', `ST-TEST0001_${key}`);
const cloud = (name: string, key: string, device = '_7') => reg(`sensor.tempest_${name}`, 'weatherflow_cloud', `42${device}_${key}`);
const state = (entity_id: string, value: string, unit?: string, extra: Record<string, unknown> = {}): HaState => ({
	entity_id, state: value, attributes: { ...(unit ? { unit_of_measurement: unit } : {}), ...extra }
});

const registry = [
	local('temperature', 'air_temperature'), local('humidity', 'relative_humidity'), local('station_pressure', 'station_pressure'),
	local('wind_average', 'wind_average'), local('wind_gust', 'wind_gust'), local('wind_lull', 'wind_lull'),
	local('wind_speed', 'wind_speed'), local('wind_direction', 'wind_direction'), local('wind_direction_average', 'wind_direction_average'),
	local('rain_minute', 'rain_accumulation_previous_minute'), local('rain_rate', 'rain_rate'), local('uv', 'uv'),
	local('solar', 'solar_radiation'), local('lux', 'illuminance'), local('strike_count', 'lightning_strike_count'),
	local('strike_distance', 'lightning_strike_last_distance'), local('strike_time', 'lightning_strike_last_epoch'),
	local('battery', 'battery'), reg('sensor.st_rssi', 'weatherflow', 'ST-TEST0001_rssi', 'integration'),
	cloud('temperature', 'air_temperature', ''), cloud('pressure', 'sea_level_pressure', ''),
	cloud('rain_today', 'precip_accum_local_day', ''), cloud('rain_today_final', 'precip_accum_local_day_final', ''),
	cloud('rain_yesterday', 'precip_accum_local_yesterday', ''),
	reg('weather.home', 'met', 'met-home'), reg('weather.tempest', 'weatherflow_cloud', 'weatherflow_forecast_42')
];

const states = (): HaState[] => [
	state('sensor.st_temperature', '64.4', '°F'), state('sensor.tempest_temperature', '50', '°F'),
	state('sensor.st_humidity', '60', '%'), state('sensor.st_station_pressure', '29.0', 'inHg'),
	state('sensor.tempest_pressure', '30.0', 'inHg'), state('sensor.st_wind_average', '10', 'mph'),
	state('sensor.st_wind_gust', '20', 'mph'), state('sensor.st_wind_lull', 'unavailable', 'mph'),
	state('sensor.st_wind_speed', '10', 'mph'), state('sensor.st_wind_direction', '180', '°'),
	state('sensor.st_wind_direction_average', '190', '°'), state('sensor.st_rain_minute', '0', 'in'),
	state('sensor.st_rain_rate', '0', 'in/h'), state('sensor.tempest_rain_today', '0.5', 'in'),
	state('sensor.tempest_rain_yesterday', '0.25', 'in'), state('sensor.st_uv', '2', 'UV index'),
	state('sensor.st_solar', '100', 'W/m²'), state('sensor.st_lux', '9000', 'lx'), state('sensor.st_strike_count', '0'),
	state('sensor.st_strike_distance', 'unknown', 'mi'), state('sensor.st_strike_time', 'unknown'),
	state('sensor.st_battery', '2.6', 'V'),
	state('weather.home', 'rainy', undefined, { temperature_unit: '°F', wind_speed_unit: 'mph', attribution: 'Weather forecast from met.no' }),
	state('weather.tempest', 'partlycloudy', undefined, { temperature_unit: '°F', wind_speed_unit: 'mph', attribution: 'Weather data delivered by WeatherFlow/Tempest API' })
];

const forecastRows = (type: string) => Array.from({ length: type === 'daily' ? 5 : 30 }, (_, i) => ({
	datetime: new Date(thisHour + i * (type === 'daily' ? 24 * HOUR : HOUR)).toISOString(),
	condition: 'sunny', temperature: 68, templow: 50, precipitation_probability: 10, wind_speed: 10, wind_bearing: 90
}));

/** Just enough of the WebSocket API. Records every command it is sent. */
function fakeHa(token: string, reported?: string) {
	const server = new WebSocketServer({ port: 0 });
	const commands: Record<string, any>[] = [];
	let client: WebSocket | null = null;
	let subscription = 0;
	server.on('connection', (ws) => {
		client = ws;
		ws.send(JSON.stringify({ type: 'auth_required' }));
		ws.on('message', (data) => {
			const m = JSON.parse(data.toString());
			if (m.type === 'auth')
				return ws.send(JSON.stringify(m.access_token === token ? { type: 'auth_ok' } : { type: 'auth_invalid', message: 'Invalid access token' }));
			commands.push(m);
			const reply = (result: unknown) => ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result }));
			if (m.type === 'ping') ws.send(JSON.stringify({ id: m.id, type: 'pong' }));
			else if (m.type === 'subscribe_events') (subscription = m.id), reply(null);
			else if (m.type === 'get_states') reply(states().map((s) => (reported ? { ...s, last_updated: reported } : s)));
			else if (m.type === 'config/entity_registry/list') reply(registry);
			else if (m.type === 'call_service')
				reply({ response: { [m.target.entity_id]: { forecast: forecastRows(m.service_data.type) } } });
			else if (m.type === 'recorder/statistics_during_period') {
				const step = m.period === 'hour' ? HOUR : 300_000;
				const rows: Record<string, unknown[]> = {};
				// Two hours of history ending with the last full hour, the same however often it is asked for.
				for (let t = thisHour - 2 * HOUR; t < thisHour; t += step) {
					if (t < Date.parse(m.start_time) || t >= Date.parse(m.end_time)) continue;
					const add = (id: string, row: object) => (rows[id] ??= []).push({ start: t, ...row });
					add('sensor.st_temperature', { mean: 68, min: 59, max: 77 });
					add('sensor.st_humidity', { mean: 50, min: 50, max: 50 });
					add('sensor.st_wind_average', { mean: 5, min: 5, max: 5 });
					add('sensor.tempest_pressure', { mean: 30, min: 30, max: 30 });
					add('sensor.st_rain_minute', { change: m.period === 'hour' ? 0.12 : 0.01 });
				}
				reply(rows);
			}
		});
	});
	return {
		url: () => `http://127.0.0.1:${(server.address() as { port: number }).port}`,
		commands,
		reported,
		change(entity: string, value: string, unit?: string, extra?: Record<string, unknown>, at?: string) {
			client!.send(JSON.stringify({
				id: subscription, type: 'event',
				event: { event_type: 'state_changed', data: { entity_id: entity, new_state: { ...state(entity, value, unit, extra), last_updated: at } } }
			}));
		},
		close() {
			client?.terminate();
			server.close();
		}
	};
}

describe('entity mapping and units', () => {
	it('matches by platform and key, prefers as documented and honours overrides', () => {
		const m = mapEntities(registry, {}, null, null);
		expect(m.airTemp).toEqual(['sensor.st_temperature', 'sensor.tempest_temperature']);
		expect(m.windDir).toEqual(['sensor.st_wind_direction_average', 'sensor.st_wind_direction']);
		expect(m.rainToday).toEqual(['sensor.tempest_rain_today']);
		expect(m.rssi).toEqual([]); // disabled in Home Assistant
		expect(mapEntities(registry, { AIR_TEMP: 'sensor.other' }, null, null).airTemp).toEqual(['sensor.other']);
		expect(mapEntities(registry, {}, 'ST-SOMEONE', 99).airTemp).toEqual([]);
	});
	it('converts to metric and never invents zeros', () => {
		expect(toBase(212, 'temp', '°F')).toBeCloseTo(100);
		expect(toBase(10, 'speed', 'mph')).toBeCloseTo(4.4704);
		expect(toBase(30, 'pressure', 'inHg')).toBeCloseTo(1015.9, 1);
		expect(toBase(1, 'depth', 'in')).toBeCloseTo(25.4);
		expect(toBase(1, 'speed', 'furlongs')).toBeNull();
		for (const value of ['unavailable', 'unknown', ''])
			expect(stateValue(state('sensor.x', value, '°C'), 'temp')).toBeNull();
		expect(stateValue(undefined, 'temp')).toBeNull();
	});
	it('builds the socket address', () => {
		expect(socketUrl('http://ha.example:8123/')).toBe('ws://ha.example:8123/api/websocket');
		expect(socketUrl('https://ha.example')).toBe('wss://ha.example/api/websocket');
	});
});

describe('forecast and statistics', () => {
	it('keeps the provider credit and converts units', () => {
		const f = parseHaForecast(forecastRows('daily'), forecastRows('hourly'), states().at(-2)!, TZ, thisHour);
		expect(f).toMatchObject({ condition: 'rain', attribution: 'Weather forecast from met.no' });
		expect(f.daily[0].high).toBeCloseTo(20);
		expect(f.hourly[0].windAvg).toBeCloseTo(4.47, 1);
	});

	it('takes each hour from one source, so rain is not counted twice', () => {
		const t = Date.parse('2026-06-01T12:00:00Z');
		const series = seriesFrom(
			{ r: [{ start: t, change: 6 }, { start: t + HOUR, change: 3 }], t: [{ start: t, mean: 10, min: 5, max: 30 }] },
			{ ...mapEntities([], {}, null, null), rainMinute: ['r'], airTemp: ['t'] },
			new Map([['r', 'mm'], ['t', '°C']])
		);
		const store = new Store(':memory:', TZ);
		const obs = (time: number) => ({
			...Object.fromEntries(['airTemp', 'feelsLike', 'humidity', 'dewPoint', 'pressure', 'stationPressure', 'windLull',
				'windAvg', 'windGust', 'windDir', 'uv', 'solarRadiation', 'illuminance', 'strikes', 'strikeDistance', 'battery'].map((k) => [k, null])),
			time, rain: 0.1, intervalMin: 1
		}) as Obs;
		// First hour: observed for only 10 minutes. Second hour: observed completely.
		store.insertObs(Array.from({ length: 10 }, (_, i) => obs(t + i * 60_000)));
		store.insertObs(Array.from({ length: 60 }, (_, i) => obs(t + HOUR + i * 60_000)));
		for (let i = 0; i < 2; i++) store.insertStats(hourlyStats(series, null, TZ));
		const rain = store.history('rain', 'all', t + 3 * HOUR);
		expect(rain.points.map((p) => p.avg)).toEqual([12]); // 6 imported + 60 × 0.1 observed
		expect(store.records(t + 3 * HOUR).allTime.find((r) => r.key === 'highTemp')?.value).toBe(30);
		store.close();
	});
});

describe('Home Assistant mode', () => {
	const ha = fakeHa('good-token');
	const dir = mkdtempSync(join(tmpdir(), 'wx-ha-'));
	const { mock: _, ...before } = { ...config };
	const settings = () => ({
		tempestToken: 'placeholder', tempestSource: 'ha' as const, haUrl: ha.url(), haToken: 'good-token', haWeatherEntity: null,
		haEntities: {}, stationElevation: 8, tempestSerial: null, tempestStationId: null, dataDir: dir,
		latitude: null, longitude: null, purpleAirKey: null
	});
	const logs: string[] = [];
	const spies = (['log', 'warn'] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a) => void logs.push(a.join(' '))));
	afterAll(() => {
		stopCollector();
		ha.close();
		Object.assign(config, before);
		for (const s of spies) s.mockRestore();
		rmSync(dir, { recursive: true });
	});

	it('reports a bad token clearly and keeps running', async () => {
		Object.assign(config, settings(), { haToken: 'wrong-secret', dataDir: join(dir, 'bad') });
		await startCollector();
		await expect.poll(() => logs.join('\n')).toContain('rejected HA_TOKEN');
		expect(getSnapshot()).toMatchObject({ current: null, mock: false });
		expect(logs.join('\n')).not.toContain('wrong-secret');
		stopCollector();
	});

	it('maps, samples, converts, imports history and follows changes', async () => {
		vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
		Object.assign(config, settings());
		expect(config.mock).toBe(false);
		await startCollector();
		await expect.poll(() => getSnapshot().current && getSnapshot().forecast, { timeout: 5000 }).toBeTruthy();
		const snap = getSnapshot();
		expect(snap.current).toMatchObject({
			airTemp: 18, humidity: 60, pressure: 1015.9, windAvg: 4.5, windGust: 8.9, windDir: 190,
			rainRate: 0, rainToday: 12.7, rainYesterday: 6.35
		});
		// A sensor that has never reported is missing, not zero, and does not hide the rest.
		expect(snap.current!.windLull).toBeNull();
		expect(snap.forecast!.attribution).toContain('WeatherFlow');
		expect(getStationInfo()).toMatchObject({ online: true, batteryVolts: 2.6, signalRssi: null });

		await expect.poll(() => getStore()!.history('airTemp', 'all').points[0]?.max).toBeGreaterThanOrEqual(25);

		const wind: unknown[] = [];
		const strikes: unknown[] = [];
		const rain: unknown[] = [];
		bus.on('rapidWind', (w) => wind.push(w));
		bus.on('strike', (s) => strikes.push(s));
		bus.on('rainStart', (r) => rain.push(r));
		ha.change('sensor.st_wind_speed', '22.369', 'mph');
		ha.change('sensor.st_rain_minute', '0.02', 'in', { last_reset: 'a' });
		ha.change('sensor.st_strike_distance', '5', 'mi');
		ha.change('sensor.st_strike_time', new Date().toISOString());
		await expect.poll(() => strikes.length).toBe(1);
		expect(strikes[0]).toMatchObject({ distance: 8 });
		expect(wind[0]).toMatchObject({ windAvg: 10, windDir: 180 });
		expect(rain).toHaveLength(1);
		bus.removeAllListeners();

		// A sensor going away keeps its last reading rather than becoming zero.
		const next = Date.now() - (Date.now() % 60_000) + 60_000;
		ha.change('sensor.st_humidity', 'unavailable');
		vi.setSystemTime(next + 1000);
		await expect.poll(() => getSnapshot().current!.time, { timeout: 8000 }).toBe(next);
		expect(getSnapshot().current).toMatchObject({ humidity: 60, airTemp: 18 });
		expect(getStore()!.latestObs()!.humidity).toBeNull();
		vi.useRealTimers();

		const published = JSON.stringify([getSnapshot(), getStationInfo(), getStore()!.records(), getStore()!.history('pressure', 'all')]);
		expect(published).not.toMatch(/good-token|sensor\.|ST-TEST|stationPressure|elevation|982\.\d/);
		expect(logs.join('\n')).not.toContain('good-token');
		expect(logs.join('\n')).toContain('airTemp=sensor.st_temperature');
	}, 20_000);

	it('only ever reads, and the one service it calls is weather.get_forecasts', () => {
		const allowed = ['subscribe_events', 'get_states', 'config/entity_registry/list', 'recorder/statistics_during_period', 'call_service', 'ping'];
		expect(ha.commands.filter((c) => !allowed.includes(c.type))).toEqual([]);
		for (const c of ha.commands.filter((c) => c.type === 'call_service'))
			expect([c.domain, c.service, c.return_response]).toEqual(['weather', 'get_forecasts', true]);
	});
});

describe('forecasts from weather entities that give less', () => {
	const weather = states().at(-2)!;
	const without = (rows: object[], ...keys: string[]) =>
		rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));
	const parse = (daily: object[], hourly: object[]) => parseHaForecast(daily as any, hourly as any, weather, TZ, thisHour);

	it('leaves the chance of precipitation unknown, not zero', () => {
		const f = parse(without(forecastRows('daily'), 'precipitation_probability'),
			without(forecastRows('hourly'), 'precipitation_probability'));
		expect(f.daily).toHaveLength(5);
		expect(f.hourly).toHaveLength(30);
		expect([f.daily[0].precipProbability, f.hourly[0].precipProbability]).toEqual([null, null]);
	});

	it('accepts either list alone and says why it rejects both', () => {
		expect(parse([], forecastRows('hourly')).daily).toEqual([]);
		expect(parse(forecastRows('daily'), []).hourly).toEqual([]);
		expect(() => parse([], [])).toThrow('without data');
		expect(() => parse(without(forecastRows('daily'), 'templow'), without(forecastRows('hourly'), 'wind_bearing')))
			.toThrow(/missing wind_direction\).*missing air_temp_low/);
	});

	it('merges day and night entries into days', () => {
		const at = (time: string) => `2026-07-0${time}-07:00`;
		const merged = mergeTwiceDaily([
			{ datetime: at('1T18:00:00'), is_daytime: false, temperature: 50 },
			{ datetime: at('2T06:00:00'), is_daytime: true, temperature: 80, precipitation_probability: null },
			{ datetime: at('2T18:00:00'), is_daytime: false, temperature: 55, precipitation_probability: 40 },
			{ datetime: at('3T06:00:00'), is_daytime: true, temperature: 78 }
		], TZ);
		expect(merged.map((d) => [d.temperature, d.templow, d.precipitation_probability])).toEqual([[80, 55, 40], [78, undefined, null]]);
	});
});

describe('a station that has stopped reporting', () => {
	const ha = fakeHa('good-token', new Date(Date.now() - 3 * HOUR).toISOString());
	const dir = mkdtempSync(join(tmpdir(), 'wx-ha-stale-'));
	const { mock: _, ...before } = { ...config };
	// Installed when the tests run, so they do not replace the spies of the tests above.
	let spies: { mockRestore(): void }[] = [];
	beforeAll(() => {
		spies = (['log', 'warn'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
	});
	afterAll(() => {
		stopCollector();
		ha.close();
		Object.assign(config, before);
		for (const s of spies) s.mockRestore();
		rmSync(dir, { recursive: true });
	});

	it('keeps the true observation time and reports the station offline', async () => {
		Object.assign(config, {
			tempestToken: 'placeholder', tempestSource: 'ha', haUrl: ha.url(), haToken: 'good-token', haWeatherEntity: null,
			haEntities: {}, stationElevation: 8, tempestSerial: null, tempestStationId: null, dataDir: dir,
			latitude: null, longitude: null, purpleAirKey: null
		});
		await startCollector();
		const reported = Date.parse(ha.reported!);
		const expected = reported - (reported % 60_000);
		await expect.poll(() => getStationInfo().lastObservation, { timeout: 5000 }).toBe(expected);
		// Statistics the recorder keeps repeating must not count as newer observations.
		await expect.poll(() => getStore()!.history('airTemp', 'all').points.length).toBeGreaterThan(0);
		expect(getStore()!.latestObs()!.time).toBe(expected);
		expect(getStationInfo().online).toBe(false);

		ha.change('sensor.st_temperature', '66', '°F', { }, new Date().toISOString());
		await expect.poll(() => getStationInfo().online, { timeout: 8000 }).toBe(true);
	}, 20_000);
});
