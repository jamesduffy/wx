import * as SunCalc from 'suncalc';
import type { SunMoon } from '../types';
import { dayStart, zoneOffset } from './time';

// Callers must pass the PUBLIC (offset) location: precise sun times reveal position.
const minute = (t: number) => Math.round(t / 60_000) * 60_000;

export function sunTimes(t: number, lat: number, lon: number, timeZone: string) {
	const noon = dayStart(t, timeZone) + 12 * 3_600_000;
	const times = SunCalc.getTimes(new Date(noon), lat, lon, 0, zoneOffset(noon, timeZone) / 60_000);
	const at = (d: Date | null, fallback: number) => minute(d ? d.getTime() : fallback);
	return {
		sunrise: at(times.sunrise, noon - 6 * 3_600_000),
		sunset: at(times.sunset, noon + 6 * 3_600_000),
		solarNoon: at(times.solarNoon, noon)
	};
}

export function sunMoon(t: number, lat: number, lon: number, timeZone: string): SunMoon {
	const moon = SunCalc.getMoonIllumination(new Date(t));
	return {
		...sunTimes(t, lat, lon, timeZone),
		sunAltitude: Math.round(SunCalc.getPosition(new Date(t), lat, lon).altitude * 10) / 10,
		moonPhase: moon.phase,
		moonIllumination: moon.fraction
	};
}
