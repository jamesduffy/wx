import type { Current, Forecast, Metric } from '../types';

export function round(v: number, places = 1): number {
	const k = 10 ** places;
	return Math.round(v * k) / k;
}

const CURRENT_PLACES: Partial<Record<keyof Current, number>> = {
	humidity: 0, airDensity: 3, windDir: 0, rainRate: 2, rainToday: 2, rainYesterday: 2,
	solarRadiation: 0, illuminance: 0, strikesLastHour: 0
};

/** Every published reading is rounded to sensor-level precision (1 decimal unless listed). */
export function roundCurrent(c: Current): Current {
	const out = { ...c } as Record<string, unknown>;
	for (const [key, v] of Object.entries(c)) {
		if (typeof v !== 'number' || key === 'time' || key === 'lastStrikeTime') continue;
		out[key] = round(v, CURRENT_PLACES[key as keyof Current] ?? 1);
	}
	return out as unknown as Current;
}

export const metricPlaces = (metric: Metric) => (metric === 'rain' ? 2 : 1);

export function roundForecast(f: Forecast): Forecast {
	return {
		...f,
		hourly: f.hourly.map((h) => ({
			...h, airTemp: round(h.airTemp), precipProbability: h.precipProbability === null ? null : round(h.precipProbability, 0),
			windAvg: round(h.windAvg), windDir: round(h.windDir, 0)
		})),
		daily: f.daily.map((d) => ({
			...d, high: round(d.high), low: round(d.low), precipProbability: d.precipProbability === null ? null : round(d.precipProbability, 0)
		}))
	};
}
