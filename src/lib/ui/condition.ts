import type { Condition, Snapshot } from '../types';

/**
 * The condition to put into words. The station's own sensors beat the forecast;
 * without a forecast it is estimated from measurements, or left out (null) when
 * nothing measured says what the sky is doing.
 */
export function conditionNow(snapshot: Snapshot, now: number): Condition | null {
	const c = snapshot.current;
	const forecast = snapshot.forecast?.condition ?? null;
	if (!c || now - c.time > 10 * 60_000) return forecast;
	if (
		c.lastStrikeTime !== null &&
		now - c.lastStrikeTime < 30 * 60_000 &&
		(c.lastStrikeDistance ?? Infinity) <= 16
	)
		return 'storm';
	if (c.rainRate !== null && c.rainRate > 0 && forecast !== 'storm' && forecast !== 'snow')
		return c.rainRate < 0.5 ? 'drizzle' : 'rain';
	if (forecast) return forecast;
	if ((snapshot.air?.aqi ?? 0) > 100) return 'haze';

	// Compare sunlight with a cloudless sky at this sun height (Haurwitz model).
	const s = Math.sin((snapshot.sunMoon.sunAltitude * Math.PI) / 180);
	if (snapshot.sunMoon.sunAltitude < 10 || c.solarRadiation === null) return null;
	const share = c.solarRadiation / (1098 * s * Math.exp(-0.059 / s));
	return share >= 0.75 ? 'clear' : share >= 0.4 ? 'partly-cloudy' : 'cloudy';
}
