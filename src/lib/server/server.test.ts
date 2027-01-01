import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { aqiCategory, correctPm25, pm25ToAqi } from './aqi';
import { bus } from './bus';
import { Store, type Obs } from './db';
import { frameAncestors, withSecurityHeaders } from './headers';
import { installStaticHeaders } from './static-headers';
import { createServer } from 'node:http';
import { roundCurrent } from './round';
import { scrub } from './http';
import { offsetLocation, PLACEHOLDER } from './location';
import { dewPoint, feelsLike, seaLevelPressure, wetBulb } from './meteo';
import { parseAlerts } from './nws';
import { createSocket } from 'node:dgram';
import { config } from './config';
import { openUdp, parseUdp } from './udp';
import { parseSensor } from './purpleair';
import { liveResponse } from './sse';
import { parseForecast, parseMessage, parseObservations, parseObsSt, parseStations } from './tempest';
import { addDays, dayStart } from './time';
import { currentFrom, getPublicLocation, getSnapshot, getStationInfo, getStore, startCollector, stopCollector } from './collector';

const TZ = 'America/Los_Angeles';
const HOUR = 3_600_000;

const obs = (time: number, over: Partial<Obs> = {}): Obs => ({
	time, airTemp: 10, feelsLike: 10, humidity: 50, dewPoint: 0, pressure: 1015, stationPressure: 1010,
	windLull: 0, windAvg: 1, windGust: 2, windDir: 270, rain: 0, uv: 0, solarRadiation: 0, illuminance: 0,
	strikes: 0, strikeDistance: null, battery: 2.6, intervalMin: 1, ...over
});

describe('air quality', () => {
	it('applies the extended EPA correction', () => {
		expect(correctPm25(20, 50)).toBeCloseTo(0.524 * 20 - 0.0862 * 50 + 5.75, 6);
		expect(correctPm25(700, 40)).toBeCloseTo(4.21e-4 * 700 ** 2 + 0.392 * 700 + 3.44, 6);
		// continuous across both joins
		expect(correctPm25(569.999, 40)).toBeCloseTo(correctPm25(570.001, 40), 1);
		expect(correctPm25(610.999, 40)).toBeCloseTo(correctPm25(611.001, 40), 1);
		expect(correctPm25(0, 100)).toBe(0);
	});
	it('uses the current EPA breakpoints', () => {
		for (const [pm, aqi] of [[0, 0], [9, 50], [9.05, 50], [9.1, 51], [35.4, 100], [35.5, 101], [55.5, 151], [125.5, 201], [225.5, 301], [325.4, 500]])
			expect(pm25ToAqi(pm)).toBe(aqi);
		expect(aqiCategory(101)).toBe('sensitive');
	});
	it('ignores stale or incomplete sensor data', () => {
		const now = 2_000_000_000_000;
		expect(parseSensor({ sensor: { 'pm2.5_cf_1': 10, humidity: 40, last_seen: now / 1000 } }, now)?.category).toBeDefined();
		expect(parseSensor({ sensor: { 'pm2.5_cf_1': 10, humidity: 40, last_seen: now / 1000 - 7200 } }, now)).toBeNull();
		expect(parseSensor({ sensor: {} }, now)).toBeNull();
	});
});

describe('derived values', () => {
	it('computes dew point, wet bulb, wind chill and sea-level pressure', () => {
		expect(dewPoint(20, 50)).toBeCloseTo(9.3, 1);
		expect(wetBulb(20, 100, 1013.25)).toBeCloseTo(20, 2);
		expect(wetBulb(20, 50, 1013.25)).toBeCloseTo(13.8, 0);
		expect(feelsLike(0, 50, 5)).toBeLessThan(-3);
		expect(seaLevelPressure(1000, 0)).toBeCloseTo(1000, 6);
		expect(seaLevelPressure(1000, 100)).toBeCloseTo(1012, 0);
	});
});

describe('local days and rollups', () => {
	it('handles daylight saving transitions', () => {
		const spring = dayStart(Date.parse('2026-03-08T20:00:00Z'), TZ);
		expect(spring).toBe(Date.parse('2026-03-08T08:00:00Z'));
		expect(addDays(spring, 1, TZ) - spring).toBe(23 * HOUR);
		const fall = dayStart(Date.parse('2026-11-01T20:00:00Z'), TZ);
		expect(addDays(fall, 1, TZ) - fall).toBe(25 * HOUR);
	});

	it('rolls up by local day, idempotently', () => {
		const store = new Store(':memory:', TZ);
		const day = Date.parse('2026-11-01T07:00:00Z');
		const rows = [
			obs(day - 60_000, { airTemp: 1, rain: 9 }),
			obs(day, { airTemp: 5, rain: 1 }),
			obs(day + 24.5 * HOUR, { airTemp: 25, rain: 2 }), // still Nov 1: the day is 25 h long
			obs(day + 25 * HOUR, { airTemp: -3, rain: 4 })
		];
		store.insertObs(rows);
		store.insertObs(rows);
		const now = day + 40 * HOUR;
		const rain = store.history('rain', 'all', now);
		expect(rain.points.map((p) => p.avg)).toEqual([9, 3, 4]);
		expect(store.history('airTemp', 'all', now).points[1]).toEqual({ time: day, min: 5, avg: 15, max: 25 });
		const records = store.records(now);
		expect(records.allTime.find((r) => r.key === 'highTemp')).toMatchObject({ value: 25, time: day + 24.5 * HOUR });
		expect(records.allTime.find((r) => r.key === 'lowTemp')).toMatchObject({ value: -3, time: day + 25 * HOUR });
		expect(records.allTime.find((r) => r.key === 'wettestDay')).toMatchObject({ value: 9 });
		expect(records.allTime.some((r) => r.key === 'mostStrikes')).toBe(false);
		expect(records.since).toBe(day - 60_000);
		store.close();
	});
});

describe('backup', () => {
	it('writes a readable copy and prunes old ones', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'wx-test-'));
		const store = new Store(':memory:', TZ);
		store.insertObs([obs(Date.parse('2026-06-01T12:00:00Z'))]);
		for (let d = 1; d <= 3; d++) await store.backup(dir, Date.parse(`2026-06-0${d}T12:00:00Z`), 2);
		expect(readdirSync(dir).sort()).toEqual(['wx-2026-06-02.db', 'wx-2026-06-03.db']);
		const copy = new Store(join(dir, 'wx-2026-06-03.db'), TZ);
		expect(copy.latestObs()?.airTemp).toBe(10);
		copy.close();
		store.close();
		rmSync(dir, { recursive: true });
	});
});

describe('elevation privacy', () => {
	it('publishes nothing that depends on station pressure', () => {
		const t = Date.now() - 60_000;
		const published = [1010, 930].map((stationPressure) => {
			const store = new Store(':memory:', TZ);
			store.insertObs([obs(t, { stationPressure, airTemp: 12.3456, pressure: 1015.4321 })]);
			const out = {
				current: currentFrom(store.latestObs()!, store),
				history: store.history('pressure', '24h'),
				all: store.history('pressure', 'all'),
				records: store.records()
			};
			store.close();
			return out;
		});
		expect(published[0]).toEqual(published[1]);
		expect(published[0].current).toMatchObject({ pressure: 1015.4, airTemp: 12.3 });
		expect(published[0].current!.airDensity).toBe(Math.round((101540 / (287.05 * 285.45)) * 1000) / 1000);
		expect(JSON.stringify(published[0])).not.toMatch(/stationPressure|\.\d{4,}/);
	});
	it('rounds every number', () => {
		const c = roundCurrent({ time: 5, airTemp: 1.2345, humidity: 50.6, lastStrikeTime: 7, lastStrikeDistance: null } as never);
		expect(c).toEqual({ time: 5, airTemp: 1.2, humidity: 51, lastStrikeTime: 7, lastStrikeDistance: null });
	});
});

describe('missing readings', () => {
	const blank = { airTemp: null, humidity: null, pressure: null, windAvg: null, windGust: null, windLull: null,
		windDir: null, uv: null, solarRadiation: null, illuminance: null, rain: null, feelsLike: null, dewPoint: null };

	it('keeps the last reported values, never zero', () => {
		const t = Date.now() - 120_000;
		const store = new Store(':memory:', TZ);
		store.insertObs([obs(t), obs(t + 60_000, blank)]);
		expect(currentFrom(store.latestObs()!, store)).toMatchObject({ airTemp: 10, humidity: 50, windAvg: 1, pressure: 1015 });
		expect(store.history('airTemp', 'all').points[0]).toMatchObject({ min: 10, avg: 10 });
		store.close();
	});

	it('withholds the reading when there is nothing recent', () => {
		const t = Date.now();
		const store = new Store(':memory:', TZ);
		store.insertObs([obs(t - 3 * HOUR), obs(t, blank)]);
		expect(currentFrom(store.latestObs()!, store)).toBeNull();
		store.close();
	});

	it('carries or drops forecast entries instead of using zero', () => {
		const now = 1700000000000;
		const hour = (n: number, over = {}) => ({ time: now / 1000 + n * 3600, air_temperature: 15, precip_probability: 10, wind_avg: 2, wind_direction: 90, ...over });
		const f = parseForecast({ forecast: {
			daily: [{ day_start_local: now / 1000, air_temp_high: 20, air_temp_low: 10, precip_probability: 0 }, { day_start_local: now / 1000 + 86400 }],
			hourly: [hour(1, { air_temperature: null }), hour(2), hour(3, { air_temperature: null, wind_avg: undefined })]
		} }, now);
		expect(f.daily).toHaveLength(1);
		expect(f.hourly.map((h) => [h.airTemp, h.windAvg])).toEqual([[15, 2], [15, 2]]);
	});
});

describe('partial stations', () => {
	it('publishes the temperature when everything else is missing', () => {
		const t = Date.now() - 30_000;
		const store = new Store(':memory:', TZ);
		const nothing = Object.fromEntries(['feelsLike', 'humidity', 'dewPoint', 'pressure', 'stationPressure', 'windLull', 'windAvg',
			'windGust', 'windDir', 'rain', 'uv', 'solarRadiation', 'illuminance', 'strikes'].map((k) => [k, null]));
		store.insertObs([obs(t, nothing)]);
		const c = currentFrom(store.latestObs()!, store)!;
		const { time, airTemp, ...rest } = c;
		expect(airTemp).toBe(10);
		expect(Object.values(rest).every((v) => v === null)).toBe(true);
		store.close();
	});
});

describe('coarse history buckets', () => {
	const t = Date.parse('2026-06-01T12:00:00Z');
	const rainTotal = (store: Store) => store.total('rain', t - HOUR, t + HOUR);
	const fine = [0, 1, 2, 3, 4].map((m) => obs(t + m * 60_000, { rain: 1 }));
	const coarse = obs(t + 4 * 60_000 + 30_000, { rain: 5, intervalMin: 5 });

	it('never counts a period twice, whichever arrives first', () => {
		for (const batches of [[fine, [coarse]], [[coarse], fine]]) {
			const store = new Store(':memory:', TZ);
			for (const batch of batches) store.insertObs(batch);
			store.insertObs(batches[0]);
			expect(rainTotal(store)).toBe(5);
			expect(store.history('rain', 'all', t + HOUR).points.map((p) => p.avg)).toEqual([5]);
			store.close();
		}
	});

	it('infers the bucket size from spacing', () => {
		const row = (m: number) => [t / 1000 + m * 60, 0, 1, 2, 0, 3, 1000, 10, 50, 0, 0, 0, 1, 0, 0, 0, 2.6, 1];
		const rows = parseObservations({ type: 'obs_st', obs: [row(0), row(5), row(10), row(15)] }, 0);
		expect(rows.map((r) => r.intervalMin)).toEqual([5, 5, 5, 5]);
	});
});

describe('framing by other sites', () => {
	it('keeps only web origins from FRAME_ANCESTORS', () => {
		expect(frameAncestors('https://home.example.com/lovelace, http://192.0.2.5:8123')).toEqual([
			'https://home.example.com',
			'http://192.0.2.5:8123'
		]);
		expect(frameAncestors("* 'self' file:///x https://*.example.com https://a;script-src")).toEqual([]);
	});

	it('names the allowed sites instead of denying all frames', () => {
		const h = withSecurityHeaders(new Response('ok'), ['https://home.example.com']).headers;
		expect(h.get('content-security-policy')).toBe("frame-ancestors 'self' https://home.example.com");
		expect(h.get('x-frame-options')).toBeNull();
	});
});

describe('security headers', () => {
	it('adds framing and sniffing protection without a script policy', () => {
		const h = withSecurityHeaders(new Response('ok')).headers;
		expect(h.get('x-content-type-options')).toBe('nosniff');
		expect(h.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
		expect(h.get('content-security-policy')).toBe("frame-ancestors 'none'");
		expect(h.get('strict-transport-security')).toBe('max-age=31536000');
	});
});

describe('public location', () => {
	const distance = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
		Math.hypot((a.lat - b.lat) * 111_320, (a.lon - b.lon) * 111_320 * Math.cos((b.lat * Math.PI) / 180));
	it('is stable, off-center and contains the true point', () => {
		for (let i = 0; i < 200; i++) {
			const c = offsetLocation(PLACEHOLDER.lat, PLACEHOLDER.lon, `secret-${i}`);
			expect(c).toEqual(offsetLocation(PLACEHOLDER.lat, PLACEHOLDER.lon, `secret-${i}`));
			const d = distance(c, PLACEHOLDER);
			expect(d).toBeGreaterThan(130);
			expect(d).toBeLessThan(325);
		}
		expect(offsetLocation(40, -120, 'a')).not.toEqual(offsetLocation(40, -120, 'b'));
	});
});

describe('upstream parsing', () => {
	const row = [1700000000, 0.5, 1.5, 3, 200, 3, 1000, 18, 60, 9000, 2, 100, 0.2, 1, 12, 2, 2.6, 1, 5, 0.4, 5, 1];

	it('reads obs_st arrays, preferring Rain Check when displayed', () => {
		const o = parseObsSt(row, 100)!;
		expect(o).toMatchObject({ time: 1700000000000, airTemp: 18, windAvg: 1.5, rain: 0.4, strikes: 2, strikeDistance: 12, battery: 2.6 });
		expect(o.pressure).toBeGreaterThan(o.stationPressure!);
		expect(parseObservations({ status: { status_code: 0 }, type: 'obs_st', obs: null }, 0)).toEqual([]);
		expect(() => parseObservations({ status: { status_code: 401 } }, 0)).toThrow();
	});

	it('reads socket messages', () => {
		expect(parseMessage(JSON.stringify({ type: 'rapid_wind', ob: [1700000000, 2.5, 180] }))).toEqual([
			{ type: 'rapidWind', time: 1700000000000, windAvg: 2.5, windDir: 180 }
		]);
		expect(parseMessage(JSON.stringify({ type: 'evt_strike', evt: [1700000000, 8, 1] }))[0]).toMatchObject({ distance: 8 });
		expect(parseMessage(JSON.stringify({ type: 'evt_precip' }), 5)).toEqual([{ type: 'rainStart', time: 5 }]);
		expect(parseMessage(JSON.stringify({ type: 'obs_st', obs: [row] }))).toHaveLength(1);
		expect(parseMessage('nope')).toEqual([]);
		expect(parseMessage(JSON.stringify({ type: 'ack' }))).toEqual([]);
	});

	it('picks the Tempest device from station metadata', () => {
		const body = { stations: [{ station_id: 7, latitude: 40, longitude: -120, station_meta: { elevation: 10 },
			devices: [{ device_type: 'HB', serial_number: 'x', device_id: 1 }, { device_type: 'ST', serial_number: 'y', device_id: 2, firmware_revision: 176, device_meta: { agl: 2 } }] }] };
		expect(parseStations(body, null)).toMatchObject({ deviceId: 2, elevation: 12, firmware: '176' });
		expect(() => parseStations(body, 8)).toThrow();
		expect(parseStations({ locations: body.stations }, 7).deviceId).toBe(2);
	});

	it('allow-lists forecast and alert fields', () => {
		const now = 1700000000000;
		const forecast = parseForecast({
			latitude: 12.3456, longitude: 65.4321,
			current_conditions: { icon: 'partly-cloudy-day' },
			forecast: {
				daily: [{ day_start_local: now / 1000, icon: 'possibly-thunderstorm-day', air_temp_high: 20, air_temp_low: 10, precip_probability: 40 }],
				hourly: [{ time: now / 1000 + 3600, icon: 'rainy', air_temperature: 15, precip_probability: 40, wind_avg: 2, wind_direction: 180 }]
			}
		}, now);
		expect(forecast.condition).toBe('partly-cloudy');
		expect(forecast.daily[0].condition).toBe('storm');
		expect(JSON.stringify(forecast)).not.toContain('12.3456');

		const alerts = parseAlerts({ features: [{ geometry: { coordinates: [[-65.4321, 12.3456]] }, properties: {
			id: 'urn:x', status: 'Actual', messageType: 'Alert', event: 'Flood Warning', severity: 'Severe',
			expires: new Date(now + HOUR).toISOString(), areaDesc: 'Somewhere',
			description: 'Near 12.3456, -65.4321.\n\nLAT...LON 1234 6543 1235 6544\n      1236 6545\n\nStay safe.'
		} }] }, now);
		expect(alerts).toHaveLength(1);
		expect(JSON.stringify(alerts)).not.toMatch(/12\.3456|65\.4321|6543|6545|Somewhere|urn:x/);
		expect(alerts[0].description).toContain('Stay safe.');
	});

	it('keeps secrets and coordinates out of logs', () => {
		expect(scrub('GET https://x/?token=abc123&point=12.3456,-65.4321')).not.toMatch(/abc123|12\.3456|65\.4321/);
	});
});

describe('live stream', () => {
	it('relays bus events and unsubscribes on disconnect', async () => {
		const abort = new AbortController();
		const res = liveResponse(abort.signal);
		expect(res.headers.get('x-accel-buffering')).toBe('no');
		const reader = res.body!.getReader();
		const read = async () => new TextDecoder().decode((await reader.read()).value);
		expect(await read()).toContain('retry:');
		bus.emit('rainStart', { time: 1 });
		expect(await read()).toBe('event: rainStart\ndata: {"time":1}\n\n');
		abort.abort();
		expect(bus.listenerCount('rainStart')).toBe(0);
	});
});

describe('live stream limits', () => {
	it('caps connections per address and frees them on disconnect', () => {
		const aborts = Array.from({ length: 8 }, () => new AbortController());
		for (const a of aborts) expect(liveResponse(a.signal, '192.0.2.1').status).toBe(200);
		expect(liveResponse(new AbortController().signal, '192.0.2.1').status).toBe(429);
		const other = new AbortController();
		expect(liveResponse(other.signal, '192.0.2.2').status).toBe(200);
		aborts[0].abort();
		const again = new AbortController();
		expect(liveResponse(again.signal, '192.0.2.1').status).toBe(200);
		for (const a of [...aborts, other, again]) a.abort();
		expect(bus.listenerCount('rainStart')).toBe(0);
	});
});

describe('mock mode', () => {
	afterAll(stopCollector);
	it('serves a full, flagged data set from a placeholder location', async () => {
		await startCollector();
		const snap = getSnapshot();
		expect(snap.mock).toBe(true);
		expect(snap.current).not.toBeNull();
		expect(snap.forecast!.daily).toHaveLength(10);
		expect(snap.forecast!.hourly.length).toBeGreaterThan(24);
		expect(snap.air).not.toBeNull();
		expect(getPublicLocation()).toMatchObject(PLACEHOLDER);
		expect(getStationInfo().online).toBe(true);
		const store = getStore()!;
		expect(store.history('airTemp', 'all').points.length).toBeGreaterThan(700);
		expect(store.history('aqi', '24h').points.length).toBeGreaterThan(100);
		expect(store.records().allTime.length).toBeGreaterThanOrEqual(7);
	}, 60_000);
});

const udpRow = (seconds: number, over: Record<number, unknown> = {}) => {
	const row: unknown[] = [seconds, 0.2, 1.5, 3, 200, 3, 1000, 18, 60, 9000, 2, 100, 0.5, 1, 12, 1, 2.6, 1];
	for (const [i, v] of Object.entries(over)) row[Number(i)] = v;
	return row;
};
const packet = (type: string, body: object, serial = 'ST-TEST0001') =>
	JSON.stringify({ type, serial_number: serial, hub_sn: 'HB-TEST0001', ...body });
const randomPort = () => 40000 + Math.floor(Math.random() * 20000);
const sender = (port: number) => {
	const socket = createSocket('udp4');
	return {
		send: (text: string) => new Promise((done) => socket.send(text, port, '127.0.0.1', done)),
		close: () => socket.close()
	};
};

describe('local broadcasts', () => {
	const now = 1_700_000_000_000;
	const s = now / 1000;

	it('parses each documented message', () => {
		expect(parseUdp(packet('obs_st', { obs: [udpRow(s)] }), now)).toMatchObject({ type: 'obs' });
		expect(parseUdp(packet('rapid_wind', { ob: [s, 2.3, 128] }), now)).toMatchObject({ windAvg: 2.3, windDir: 128, time: now });
		expect(parseUdp(packet('evt_precip', { evt: [s] }), now)).toMatchObject({ type: 'rainStart', time: now });
		expect(parseUdp(packet('evt_strike', { evt: [s, 27, 3848] }), now)).toMatchObject({ type: 'strike', distance: 27 });
		expect(parseUdp(packet('device_status', { timestamp: s, voltage: 2.6, rssi: -60, firmware_revision: 171 }), now))
			.toMatchObject({ rssi: -60, voltage: 2.6, firmware: '171' });
		expect(parseUdp(packet('hub_status', { firmware_revision: '35' }), now)).toMatchObject({ type: 'hubStatus' });
	});

	it('rejects malformed packets and blanks implausible values', () => {
		for (const bad of ['', 'x', 'null', '[]', packet('obs_st', { obs: 'no' }), packet('obs_st', { obs: [[s, 1]] }),
			packet('obs_st', { obs: [udpRow(s - 1e6)] }), packet('rapid_wind', { ob: [s, -1, 10] }),
			packet('obs_st', { obs: [udpRow(s)] }, ''), packet('obs_air', {}), 'x'.repeat(5000)])
			expect(parseUdp(bad, now)).toBeNull();
		const m = parseUdp(packet('obs_st', { obs: [udpRow(s, { 7: 900, 8: 'wet' })] }), now);
		expect(m?.type === 'obs' && [m.obs[0][7], m.obs[0][8], m.obs[0][6]]).toEqual([null, null, 1000]);
	});

	it('drops packets from any other address when a hub address is set', async () => {
		for (const [from, expected] of [['192.0.2.1', 0], ['127.0.0.1', 1]] as const) {
			const port = randomPort();
			const heard: unknown[] = [];
			const stopFiltered = openUdp(port, (m) => heard.push(m), from);
			const out = sender(port);
			await new Promise((r) => setTimeout(r, 50));
			await out.send(packet('hub_status', {}));
			await new Promise((r) => setTimeout(r, 100));
			expect(heard.length).toBe(expected);
			out.close();
			stopFiltered();
		}
	});

	it('counts one observation once, whatever each source stamps it', () => {
		const t = Date.parse('2026-06-01T12:00:00Z');
		for (const offset of [0, 60_000]) {
			// local packets at :37, then the same two readings truncated or rounded up to the minute
			const store = new Store(':memory:', TZ);
			const local = [obs(t + 37_000, { rain: 1, strikes: 1 }), obs(t + 97_000, { rain: 1 })];
			store.insertObs(local);
			store.insertObs(local);
			store.insertObs([obs(t + offset, { rain: 1, strikes: 1 }), obs(t + offset + 60_000, { rain: 1 })]);
			expect(store.total('rain', t, t + HOUR)).toBe(2);
			expect(store.total('strikes', t, t + HOUR)).toBe(1);
			store.close();
		}
	});
});

describe('local mode without a token', () => {
	const port = randomPort();
	const dir = mkdtempSync(join(tmpdir(), 'wx-local-'));
	const { mock: _, ...before } = { ...config };
	afterAll(() => {
		stopCollector();
		Object.assign(config, before);
		rmSync(dir, { recursive: true });
	});

	it('serves real readings only, from one station, without private values', async () => {
		Object.assign(config, {
			tempestToken: null, tempestSource: 'local', stationElevation: 123, tempestSerial: null, tempestHubIp: null,
			udpPort: port, dataDir: dir, latitude: null, longitude: null, purpleAirKey: null
		});
		expect(config.mock).toBe(false);
		await startCollector();
		expect(getSnapshot()).toMatchObject({ current: null, forecast: null, air: null, mock: false });

		const seconds = Math.floor(Date.now() / 1000);
		const out = sender(port);
		const strikes: unknown[] = [];
		const onStrike = (e: unknown) => strikes.push(e);
		bus.on('strike', onStrike);
		await out.send(packet('obs_st', { obs: [udpRow(seconds)] }));
		await out.send(packet('obs_st', { obs: [udpRow(seconds)] }));
		await out.send(packet('obs_st', { obs: [udpRow(seconds, { 7: 40 })] }, 'ST-OTHER999'));
		await out.send(packet('evt_strike', { evt: [seconds, 8, 1] }));
		await out.send(packet('evt_strike', { evt: [seconds, 8, 1] }));
		await out.send(packet('device_status', { timestamp: seconds, voltage: 2.6, rssi: -55, firmware_revision: 171 }));
		await expect.poll(() => getStationInfo().signalRssi).toBe(-55);
		out.close();
		bus.off('strike', onStrike);

		const snap = getSnapshot();
		expect(strikes).toHaveLength(1);
		expect(snap.current).toMatchObject({ airTemp: 18, rainToday: 0.5, strikesLastHour: 1 });
		expect(snap.current!.pressure).toBeGreaterThan(1010);
		expect(getStationInfo()).toMatchObject({ online: true, firmware: '171', batteryVolts: 2.6 });
		expect(getPublicLocation()).toBeNull();
		const published = JSON.stringify([snap, getStationInfo(), getStore()!.records(), getStore()!.history('pressure', '24h')]);
		expect(published).not.toMatch(/ST-|HB-|elevation|stationPressure|:1000[,}]/);
	});
});

describe('headers on files served before the hooks', () => {
	it('adds no-cache to the service worker only, and HSTS to everything', async () => {
		installStaticHeaders();
		const server = createServer((_, res) => res.writeHead(200, { etag: '"a"' }).end('ok'));
		await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
		const get = async (path: string) =>
			(await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}${path}`)).headers;
		const worker = await get('/service-worker.js?x');
		expect(worker.get('cache-control')).toBe('no-cache');
		expect(worker.get('strict-transport-security')).toBe('max-age=31536000');
		expect((await get('/art/a.svg')).get('cache-control')).toBeNull();
		server.close();
	});
});
