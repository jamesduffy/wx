// Which Home Assistant entities hold which reading, and how to convert them to metric base units.
// Keys are the entity description keys from HA core's `weatherflow` (local) and
// `weatherflow_cloud` sensor platforms; each ends the entity's registry unique_id
// (`<serial>_<key>` locally, `<station>_[<device>_]<key>` for the cloud).

export interface HaState {
	entity_id: string;
	state: string;
	attributes: Record<string, unknown>;
	last_updated?: string;
	last_reported?: string;
}

export interface RegistryEntry {
	entity_id: string;
	platform: string;
	unique_id: string;
	disabled_by: string | null;
}

export type Kind = 'temp' | 'percent' | 'pressure' | 'speed' | 'angle' | 'depth' | 'rate' | 'uv'
	| 'irradiance' | 'lux' | 'distance' | 'count' | 'time' | 'volts' | 'dbm' | 'aqi' | 'pm';

const L = 'weatherflow';
const C = 'weatherflow_cloud';

/** Candidates are in order of preference; the first with a usable value wins. */
export const FIELDS = {
	airTemp: { env: 'AIR_TEMP', kind: 'temp', from: [[L, 'air_temperature'], [C, 'air_temperature']] },
	humidity: { env: 'HUMIDITY', kind: 'percent', from: [[L, 'relative_humidity'], [C, 'relative_humidity']] },
	pressure: { env: 'PRESSURE', kind: 'pressure', from: [[C, 'sea_level_pressure']] },
	stationPressure: { env: 'STATION_PRESSURE', kind: 'pressure', from: [[L, 'station_pressure'], [C, 'barometric_pressure']] },
	windAvg: { env: 'WIND_AVG', kind: 'speed', from: [[L, 'wind_average'], [C, 'wind_avg']] },
	windGust: { env: 'WIND_GUST', kind: 'speed', from: [[L, 'wind_gust'], [C, 'wind_gust']] },
	windLull: { env: 'WIND_LULL', kind: 'speed', from: [[L, 'wind_lull'], [C, 'wind_lull']] },
	windDir: { env: 'WIND_DIR', kind: 'angle', from: [[L, 'wind_direction_average'], [C, 'wind_direction'], [L, 'wind_direction']] },
	rapidSpeed: { env: 'WIND_RAPID', kind: 'speed', from: [[L, 'wind_speed'], [C, 'wind_speed']] },
	rapidDir: { env: 'WIND_RAPID_DIR', kind: 'angle', from: [[L, 'wind_direction'], [C, 'wind_direction']] },
	rainMinute: { env: 'RAIN_MINUTE', kind: 'depth', from: [[L, 'rain_accumulation_previous_minute']] },
	rainRate: { env: 'RAIN_RATE', kind: 'rate', from: [[L, 'rain_rate']] },
	rainToday: { env: 'RAIN_TODAY', kind: 'depth', from: [[C, 'precip_accum_local_day']] },
	rainYesterday: { env: 'RAIN_YESTERDAY', kind: 'depth', from: [[C, 'precip_accum_local_yesterday']] },
	uv: { env: 'UV', kind: 'uv', from: [[L, 'uv'], [C, 'uv']] },
	solarRadiation: { env: 'SOLAR_RADIATION', kind: 'irradiance', from: [[L, 'solar_radiation'], [C, 'solar_radiation']] },
	illuminance: { env: 'ILLUMINANCE', kind: 'lux', from: [[L, 'illuminance'], [C, 'brightness']] },
	strikeCount: { env: 'STRIKE_COUNT', kind: 'count', from: [[L, 'lightning_strike_count']] },
	strikesLastHour: { env: 'STRIKES_LAST_HOUR', kind: 'count', from: [[C, 'lightning_strike_count_last_1hr']] },
	strikeDistance: { env: 'STRIKE_DISTANCE', kind: 'distance', from: [[L, 'lightning_strike_last_distance'], [C, 'lightning_strike_last_distance']] },
	strikeTime: { env: 'STRIKE_TIME', kind: 'time', from: [[L, 'lightning_strike_last_epoch'], [C, 'lightning_strike_last_epoch']] },
	battery: { env: 'BATTERY', kind: 'volts', from: [[L, 'battery']] },
	rssi: { env: 'RSSI', kind: 'dbm', from: [[L, 'rssi']] },
	aqi: { env: 'AQI', kind: 'aqi', from: [] },
	pm25: { env: 'PM25', kind: 'pm', from: [] }
} as const satisfies Record<string, { env: string; kind: Kind; from: readonly (readonly [string, string])[] }>;

export type Field = keyof typeof FIELDS;
export type Mapping = Record<Field, string[]>;

export function entityKey(e: RegistryEntry): string {
	return e.platform === L ? e.unique_id.slice(e.unique_id.indexOf('_') + 1) : e.unique_id.replace(/^(\d+_)+/, '');
}

export function mapEntities(
	registry: RegistryEntry[],
	overrides: Partial<Record<string, string>>,
	serial: string | null,
	stationId: number | null
): Mapping {
	const usable = registry.filter((e) =>
		!e.disabled_by && e.entity_id.startsWith('sensor.') && typeof e.unique_id === 'string'
		&& !(e.platform === L && serial && !e.unique_id.startsWith(`${serial}_`))
		&& !(e.platform === C && stationId !== null && !e.unique_id.startsWith(`${stationId}_`)));
	const out = {} as Mapping;
	for (const [field, spec] of Object.entries(FIELDS) as [Field, (typeof FIELDS)[Field]][]) {
		const override = overrides[spec.env];
		out[field] = override ? [override] : spec.from.flatMap(([platform, key]) =>
			usable.filter((e) => e.platform === platform && entityKey(e) === key).map((e) => e.entity_id).sort());
	}
	return out;
}

const SPEED: Record<string, number> = { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 0.514444, 'ft/s': 0.3048, 'mm/s': 0.001, 'in/s': 0.0254 };
const PRESSURE: Record<string, number> = { mbar: 1, hPa: 1, Pa: 0.01, kPa: 10, inHg: 33.8638866667, mmHg: 1.33322387415, psi: 68.9475729 };
const DEPTH: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };
const RATE: Record<string, number> = { 'mm/h': 1, 'in/h': 25.4, 'mm/d': 1 / 24, 'in/d': 25.4 / 24 };
const DISTANCE: Record<string, number> = { km: 1, m: 0.001, mi: 1.609344, ft: 0.0003048, yd: 0.0009144, nmi: 1.852 };

/** Null for units that are not understood: an unconverted number would be wrong, not missing. */
export function toBase(value: number, kind: Kind, unit: unknown): number | null {
	const u = typeof unit === 'string' ? unit : '';
	const scale = (table: Record<string, number>) => (u in table ? value * table[u] : null);
	switch (kind) {
		case 'temp': return u === '°C' ? value : u === '°F' ? (value - 32) / 1.8 : u === 'K' ? value - 273.15 : null;
		case 'speed': return scale(SPEED);
		case 'pressure': return scale(PRESSURE);
		case 'depth': return scale(DEPTH);
		case 'rate': return scale(RATE);
		case 'distance': return scale(DISTANCE);
		case 'irradiance': return u === 'W/m²' || u === '' ? value : u === 'BTU/(h⋅ft²)' ? value * 3.15459 : null;
		case 'volts': return u === 'mV' ? value / 1000 : value;
		default: return value;
	}
}

/** `unavailable`, `unknown` and anything else non-numeric are missing, never zero. */
export function stateValue(state: HaState | undefined, kind: Kind, unit?: unknown): number | null {
	if (!state || state.state === 'unavailable' || state.state === 'unknown' || state.state.trim() === '') return null;
	if (kind === 'time') {
		const t = Date.parse(state.state);
		return Number.isFinite(t) ? t : null;
	}
	const n = Number(state.state);
	return Number.isFinite(n) ? toBase(n, kind, unit ?? state.attributes.unit_of_measurement) : null;
}
