// Generated sample weather: a deterministic function of time, so history and live data agree.
import type { Condition, Forecast, WeatherAlert } from '../types';
import { airReading } from './aqi';
import type { Obs } from './db';
import { dewPoint, feelsLike } from './meteo';
import { sunTimes } from './sunmoon';
import { addDays, dayStart, zoneOffset } from './time';

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function hash(n: number, seed: number): number {
	let h = Math.imul(n ^ Math.imul(seed, 0x9e3779b1), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** Smooth value noise in 0..1 with the given period. */
function noise(t: number, period: number, seed: number): number {
	const x = t / period;
	const i = Math.floor(x);
	const f = (x - i) ** 2 * (3 - 2 * (x - i));
	return hash(i, seed) * (1 - f) + hash(i + 1, seed) * f;
}

export function mockWeather(t: number, timeZone: string) {
	const local = t + zoneOffset(t, timeZone);
	const hour = (local % DAY) / HOUR;
	const season = Math.cos(((t - Date.UTC(2024, 6, 20)) / (365.25 * DAY)) * 2 * Math.PI); // 1 = late July
	const sun = Math.max(0, Math.sin(((hour - 6) / (12.5 + 2 * season)) * Math.PI));
	const front = noise(t, 2.5 * DAY, 1);
	const cloud = Math.min(1, Math.max(0, front * 1.6 - 0.35 + (noise(t, 3 * HOUR, 2) - 0.5) * 0.5));
	const wet = front - 0.64 + (noise(t, 2 * HOUR, 3) - 0.5) * 0.3 - season * 0.08;
	const rainRate = wet > 0.02 ? Math.round(wet * 30 * 10) / 10 : 0; // mm/h
	const airTemp = 14 + 5 * season + (4 + season) * Math.sin(((hour - 9.5) / 24) * 2 * Math.PI)
		+ (noise(t, 4 * DAY, 4) - 0.5) * 7 + (noise(t, HOUR, 5) - 0.5) - cloud * 1.5;
	const humidity = Math.min(99, Math.max(25, 92 - (airTemp - 8) * 2.6 + cloud * 8 + (rainRate ? 15 : 0)));
	const windAvg = Math.max(0, 0.4 + noise(t, 5 * HOUR, 6) * 3.5 + sun * 2 + front * 2 - 1 + (noise(t, 10 * MINUTE, 7) - 0.5));
	const windDir = Math.round((270 + (noise(t, 9 * HOUR, 8) - 0.5) * 140 + (noise(t, 5 * MINUTE, 9) - 0.5) * 30 + 360) % 360);
	const storm = rainRate > 4 && noise(t, 40 * MINUTE, 10) > 0.55;
	const fog = !rainRate && hour < 9 && hour > 3 && noise(t, DAY, 11) > 0.65;
	const condition: Condition = storm ? 'storm' : rainRate >= 1 ? 'rain' : rainRate ? 'drizzle'
		: fog ? 'fog' : cloud > 0.75 ? 'cloudy' : cloud > 0.3 ? 'partly-cloudy' : 'clear';
	return {
		airTemp, humidity, windAvg, windDir, rainRate, condition,
		windGust: windAvg * 1.4 + noise(t, 7 * MINUTE, 12) * 2,
		pressure: 1018 - (front - 0.5) * 22 + Math.sin((hour / 12) * 2 * Math.PI) * 0.8,
		uv: Math.round(sun * (5 + 4 * season) * (1 - cloud * 0.6) * 10) / 10,
		solar: Math.round(sun * (700 + 280 * season) * (1 - cloud * 0.65)),
		strikes: storm && hash(Math.floor(t / MINUTE), 13) > 0.7 ? 1 : 0
	};
}

export function mockObs(t: number, timeZone: string, intervalMin = 1): Obs {
	const w = mockWeather(t, timeZone);
	return {
		time: t,
		airTemp: w.airTemp,
		feelsLike: feelsLike(w.airTemp, w.humidity, w.windAvg),
		humidity: Math.round(w.humidity),
		dewPoint: dewPoint(w.airTemp, w.humidity),
		pressure: w.pressure,
		stationPressure: w.pressure - 6,
		windLull: w.windAvg * 0.5,
		windAvg: w.windAvg,
		windGust: w.windGust,
		windDir: w.windDir,
		rain: (w.rainRate * intervalMin) / 60,
		uv: w.uv,
		solarRadiation: w.solar,
		illuminance: w.solar * 120,
		strikes: w.strikes,
		strikeDistance: w.strikes ? 4 + Math.round(noise(t, HOUR, 14) * 20) : null,
		battery: 2.6 + noise(t, DAY, 15) * 0.1,
		intervalMin
	};
}

export function mockAir(t: number) {
	const cf1 = 3 + noise(t, 6 * HOUR, 16) * 16 + Math.max(0, noise(t, 9 * DAY, 17) - 0.7) * 150;
	return airReading(t, cf1, 45 + noise(t, DAY, 18) * 20);
}

/** Two years of 10-minute history, then 1-minute data for the last two days. */
export function mockHistory(now: number, timeZone: string) {
	const obs: Obs[] = [];
	const air: ReturnType<typeof mockAir>[] = [];
	const end = now - (now % MINUTE);
	const recent = end - 2 * DAY - (end % (10 * MINUTE));
	for (let t = recent - 730 * DAY; t < recent; t += 10 * MINUTE) obs.push(mockObs(t, timeZone, 10));
	for (let t = recent; t <= end; t += MINUTE) obs.push(mockObs(t, timeZone));
	for (let t = end - 730 * DAY; t < end - 2 * DAY; t += 3 * HOUR) air.push(mockAir(t));
	for (let t = end - 2 * DAY; t <= end; t += 10 * MINUTE) air.push(mockAir(t));
	return { obs, air };
}

export function mockForecast(now: number, lat: number, lon: number, timeZone: string): Forecast {
	const firstHour = now - (now % HOUR) + HOUR;
	const hourly = Array.from({ length: 48 }, (_, i) => {
		const time = firstHour + i * HOUR;
		const w = mockWeather(time, timeZone);
		return {
			time, condition: w.condition, airTemp: w.airTemp, windAvg: w.windAvg, windDir: w.windDir,
			precipProbability: w.rainRate ? 80 : Math.round(noise(time, 8 * HOUR, 19) * 2) * 10
		};
	});
	const daily = Array.from({ length: 10 }, (_, i) => {
		const time = addDays(now, i, timeZone);
		const hours = Array.from({ length: 24 }, (_, h) => mockWeather(time + h * HOUR, timeZone));
		const wetHours = hours.filter((w) => w.rainRate > 0).length;
		const { sunrise, sunset } = sunTimes(time + 12 * HOUR, lat, lon, timeZone);
		return {
			time,
			condition: hours.find((w) => w.condition === 'storm')?.condition ?? (wetHours > 3 ? 'rain' as const : hours[14].condition),
			high: Math.max(...hours.map((w) => w.airTemp)),
			low: Math.min(...hours.map((w) => w.airTemp)),
			precipProbability: Math.min(90, wetHours * 15),
			sunrise,
			sunset
		};
	});
	return { fetchedAt: now, condition: mockWeather(now, timeZone).condition, hourly, daily };
}

export function mockAlerts(now: number, timeZone: string): WeatherAlert[] {
	return [{
		id: 'mock-alert',
		event: 'Wind Advisory',
		headline: 'Sample alert: Wind Advisory (generated data)',
		severity: 'Moderate',
		description: 'This is a generated sample alert used for development.',
		instruction: 'No action is needed.',
		expires: dayStart(now, timeZone) + 2 * DAY
	}];
}
