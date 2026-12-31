// Derived meteorological values. Inputs and outputs are metric base units.

/** Magnus formula (Alduchov & Eskridge coefficients). */
export function dewPoint(tempC: number, humidity: number): number {
	const rh = Math.min(100, Math.max(1, humidity)) / 100;
	const g = Math.log(rh) + (17.625 * tempC) / (243.04 + tempC);
	return (243.04 * g) / (17.625 - g);
}

const saturation = (t: number) => 6.112 * Math.exp((17.67 * t) / (t + 243.5));

/** Psychrometric wet bulb, solved by bisection. */
export function wetBulb(tempC: number, humidity: number, stationPressure: number): number {
	const e = (saturation(tempC) * Math.min(100, Math.max(0, humidity))) / 100;
	let lo = -60;
	let hi = tempC;
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		const guess = saturation(mid) - stationPressure * 0.000665 * (tempC - mid);
		if (guess > e) hi = mid;
		else lo = mid;
	}
	return (lo + hi) / 2;
}

/** NWS heat index above 80 °F, NWS wind chill below 50 °F with wind over 3 mph, else air temperature. */
export function feelsLike(tempC: number, humidity: number, windMs: number): number {
	const f = tempC * 1.8 + 32;
	const mph = windMs * 2.236936;
	if (f <= 50 && mph > 3) {
		const v = mph ** 0.16;
		return (35.74 + 0.6215 * f - 35.75 * v + 0.4275 * f * v - 32) / 1.8;
	}
	if (f >= 80 && humidity >= 40) {
		const r = humidity;
		const hi = -42.379 + 2.04901523 * f + 10.14333127 * r - 0.22475541 * f * r - 6.83783e-3 * f * f
			- 5.481717e-2 * r * r + 1.22874e-3 * f * f * r + 8.5282e-4 * f * r * r - 1.99e-6 * f * f * r * r;
		return (hi - 32) / 1.8;
	}
	return tempC;
}

/** Dry-air density in kg/m³. */
export const airDensity = (tempC: number, stationPressure: number) =>
	(stationPressure * 100) / (287.05 * (tempC + 273.15));

/** Station pressure reduced to sea level using the formula WeatherFlow publishes. */
export function seaLevelPressure(stationPressure: number, elevationM: number): number {
	const P0 = 1013.25, Rd = 287.05, lapse = 0.0065, g = 9.80665, T0 = 288.15;
	const k = (Rd * lapse) / g;
	return stationPressure * (1 + (P0 / stationPressure) ** k * ((lapse * elevationM) / T0)) ** (1 / k);
}
