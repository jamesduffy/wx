import { convert, unitLabel, type Kind, type UnitSystem } from '../units';
import type { AirQuality, Condition, Metric } from '../types';

const decimals: Record<UnitSystem, Record<Kind, number>> = {
	us: { temp: 0, speed: 0, pressure: 2, rain: 2, rainRate: 2, distance: 0 },
	metric: { temp: 0, speed: 0, pressure: 0, rain: 1, rainRate: 1, distance: 0 }
};

export function num(value: number | null | undefined, digits = 0): string {
	if (value === null || value === undefined || !Number.isFinite(value)) return '—';
	const s = value.toFixed(digits);
	return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
}

export function val(value: number | null | undefined, kind: Kind, system: UnitSystem, digits = decimals[system][kind]) {
	return value === null || value === undefined ? '—' : num(convert(value, kind, system), digits);
}

export function withUnit(value: number | null | undefined, kind: Kind, system: UnitSystem, digits?: number) {
	if (value === null || value === undefined) return '—';
	const unit = unitLabel[system][kind];
	return `${val(value, kind, system, digits)}${unit.startsWith('°') ? '' : ' '}${unit}`;
}

/** Temperature as a bare degree figure, e.g. "64°". */
export const deg = (c: number | null | undefined, system: UnitSystem) =>
	c === null || c === undefined ? '—' : `${val(c, 'temp', system)}°`;

/** Wind that rounds to zero has no meaningful direction. */
export const isCalm = (speed: number, system: UnitSystem) => Math.round(convert(speed, 'speed', system)) === 0;

export const compass = (degrees: number) =>
	['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][
		Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16
	];

export const fmtTime = (t: number, timeZone: string) =>
	new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(t);
export const fmtHour = (t: number, timeZone: string) =>
	new Intl.DateTimeFormat('en-US', { hour: 'numeric', timeZone }).format(t).replace(' ', ' ');
export const fmtWeekday = (t: number, timeZone: string) =>
	new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(t);
export const fmtDate = (t: number, timeZone: string) =>
	new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(t);
export const fmtDateTime = (t: number, timeZone: string) =>
	new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone }).format(t);

export function ago(t: number, now: number): string {
	const s = Math.max(0, Math.round((now - t) / 1000));
	if (s < 90) return `${s}s ago`;
	if (s < 5400) return `${Math.round(s / 60)} min ago`;
	if (s < 172800) return `${Math.round(s / 3600)} h ago`;
	return `${Math.round(s / 86400)} days ago`;
}

export const conditionLabel: Record<Condition, string> = {
	clear: 'Clear', 'partly-cloudy': 'Partly cloudy', cloudy: 'Cloudy', fog: 'Fog', drizzle: 'Drizzle',
	rain: 'Rain', storm: 'Thunderstorm', snow: 'Snow', haze: 'Haze'
};

export const aqiLabel: Record<AirQuality['category'], string> = {
	good: 'Good', moderate: 'Moderate', sensitive: 'Unhealthy for sensitive groups',
	unhealthy: 'Unhealthy', 'very-unhealthy': 'Very unhealthy', hazardous: 'Hazardous'
};

export function uvLabel(uv: number) {
	return uv < 3 ? 'Low' : uv < 6 ? 'Moderate' : uv < 8 ? 'High' : uv < 11 ? 'Very high' : 'Extreme';
}

export function moonName(phase: number): string {
	// The four principal phases are moments: give their names only within about a day.
	const principal = ['New moon', 'First quarter', 'Full moon', 'Last quarter'];
	const nearest = Math.round(phase * 4);
	if (Math.abs(phase - nearest / 4) <= 0.02) return principal[nearest % 4];
	return ['Waxing crescent', 'Waxing gibbous', 'Waning gibbous', 'Waning crescent'][Math.floor(phase * 4) % 4];
}

export const metricInfo: Record<Metric, { label: string; kind: Kind | null; unit: string; digits: number; bars?: boolean }> = {
	airTemp: { label: 'Temperature', kind: 'temp', unit: '', digits: 0 },
	feelsLike: { label: 'Feels like', kind: 'temp', unit: '', digits: 0 },
	dewPoint: { label: 'Dew point', kind: 'temp', unit: '', digits: 0 },
	humidity: { label: 'Humidity', kind: null, unit: '%', digits: 0 },
	pressure: { label: 'Pressure', kind: 'pressure', unit: '', digits: 0 },
	windAvg: { label: 'Wind speed', kind: 'speed', unit: '', digits: 0 },
	windGust: { label: 'Wind gust', kind: 'speed', unit: '', digits: 0 },
	rain: { label: 'Rainfall', kind: 'rain', unit: '', digits: 0, bars: true },
	uv: { label: 'UV index', kind: null, unit: '', digits: 1 },
	solarRadiation: { label: 'Solar radiation', kind: null, unit: 'W/m²', digits: 0 },
	strikes: { label: 'Lightning strikes', kind: null, unit: 'strikes', digits: 0, bars: true },
	aqi: { label: 'Air quality index', kind: null, unit: 'AQI', digits: 0 }
};

export function metricValue(v: number, metric: Metric, system: UnitSystem) {
	const { kind } = metricInfo[metric];
	return kind ? convert(v, kind, system) : v;
}
export function metricUnit(metric: Metric, system: UnitSystem) {
	const { kind, unit } = metricInfo[metric];
	return kind ? unitLabel[system][kind] : unit;
}
export function metricFormat(v: number, metric: Metric, system: UnitSystem) {
	const { kind, digits } = metricInfo[metric];
	const unit = metricUnit(metric, system);
	const s = kind ? val(v, kind, system) : num(v, digits);
	return unit ? `${s}${unit.startsWith('°') || unit === '%' ? '' : ' '}${unit}` : s;
}
