import type { AirQuality } from '../types';

/**
 * Extended US-wide PurpleAir correction (Barkjohn et al., Sensors 2022, 22, 9669).
 * `cf1` is the raw pm2.5_cf_1 reading, `rh` the sensor's own humidity reading (%).
 */
export function correctPm25(cf1: number, rh: number): number {
	const low = () => 0.524 * cf1 - 0.0862 * rh + 5.75;
	const high = () => 4.21e-4 * cf1 * cf1 + 0.392 * cf1 + 3.44;
	let v: number;
	if (cf1 < 570) v = low();
	else if (cf1 >= 611) v = high();
	else {
		const w = (cf1 - 570) / 41; // the paper's 0.0244·x − 13.9, without its rounding steps
		v = w * high() + (1 - w) * low();
	}
	return Math.max(0, v);
}

// EPA PM2.5 breakpoints (2024 revision): [concentration low, high, AQI low, high]
const BREAKPOINTS = [
	[0.0, 9.0, 0, 50],
	[9.1, 35.4, 51, 100],
	[35.5, 55.4, 101, 150],
	[55.5, 125.4, 151, 200],
	[125.5, 225.4, 201, 300],
	[225.5, 325.4, 301, 500]
];

export function pm25ToAqi(pm25: number): number {
	const c = Math.floor(Math.max(0, pm25) * 10 + 1e-6) / 10; // EPA truncates to 0.1
	// Above the table, extend the last segment's line.
	const [cl, ch, il, ih] = BREAKPOINTS.find((b) => c <= b[1]) ?? BREAKPOINTS[BREAKPOINTS.length - 1];
	return Math.round(((ih - il) / (ch - cl)) * (c - cl) + il);
}

export function aqiCategory(aqi: number): AirQuality['category'] {
	if (aqi <= 50) return 'good';
	if (aqi <= 100) return 'moderate';
	if (aqi <= 150) return 'sensitive';
	if (aqi <= 200) return 'unhealthy';
	if (aqi <= 300) return 'very-unhealthy';
	return 'hazardous';
}

export function airReading(time: number, cf1: number, rh: number): AirQuality {
	const pm25 = Math.round(correctPm25(cf1, rh) * 10) / 10;
	const aqi = pm25ToAqi(pm25);
	return { time, aqi, pm25, category: aqiCategory(aqi) };
}
