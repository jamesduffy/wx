// Shared contract. All values are metric base units: °C, m/s, millibar (station pressure
// already sea-level corrected), mm, km, W/m². Times are epoch milliseconds. Convert in the UI.

/** Null means the station has not reported it: show it as missing, never as zero. */
export interface Current {
	time: number;
	airTemp: number;
	feelsLike: number | null;
	humidity: number | null; // %
	dewPoint: number | null;
	wetBulb: number | null;
	deltaT: number | null;
	airDensity: number | null; // kg/m³
	pressure: number | null;
	pressureTrend: 'rising' | 'steady' | 'falling' | null;
	windAvg: number | null;
	windGust: number | null;
	windLull: number | null;
	windDir: number | null; // degrees, from
	rainRate: number | null; // mm/h
	rainToday: number | null;
	rainYesterday: number | null;
	uv: number | null;
	solarRadiation: number | null;
	illuminance: number | null; // lux
	strikesLastHour: number | null;
	lastStrikeTime: number | null;
	lastStrikeDistance: number | null; // km
}

export type Condition =
	| 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'storm' | 'snow' | 'haze';

export interface HourForecast {
	time: number;
	condition: Condition;
	airTemp: number;
	precipProbability: number | null; // %; null when the provider gives no chance
	windAvg: number;
	windDir: number;
}

export interface DayForecast {
	time: number; // local midnight
	condition: Condition;
	high: number;
	low: number;
	precipProbability: number | null;
	sunrise: number;
	sunset: number;
}

export interface Forecast {
	fetchedAt: number;
	condition: Condition; // current sky condition
	/** Credit line for the forecast provider, when it is not the station's own. */
	attribution?: string;
	hourly: HourForecast[];
	daily: DayForecast[]; // [0] is today
}

export interface AirQuality {
	time: number;
	aqi: number; // US AQI from EPA-corrected PM2.5
	pm25: number; // corrected, µg/m³
	category: 'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'very-unhealthy' | 'hazardous';
}

export interface WeatherAlert {
	id: string;
	event: string;
	headline: string;
	severity: 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';
	description: string;
	instruction: string | null;
	expires: number;
}

export interface SunMoon {
	sunrise: number;
	sunset: number;
	solarNoon: number;
	sunAltitude: number; // degrees
	moonPhase: number; // 0..1, 0 = new, 0.5 = full
	moonIllumination: number; // 0..1
}

export interface Snapshot {
	generatedAt: number;
	current: Current | null;
	forecast: Forecast | null;
	air: AirQuality | null;
	alerts: WeatherAlert[];
	sunMoon: SunMoon;
	mock: boolean; // true when serving generated sample data
}

/** Server-Sent Events on /api/live: `event:` is the key, `data:` is JSON of the value. */
export interface LiveEvents {
	current: Current;
	rapidWind: { time: number; windAvg: number; windDir: number };
	rainStart: { time: number };
	strike: { time: number; distance: number };
	air: AirQuality;
	alerts: WeatherAlert[];
	forecast: Forecast;
}

export type Metric =
	| 'airTemp' | 'feelsLike' | 'humidity' | 'dewPoint' | 'pressure' | 'windAvg' | 'windGust'
	| 'rain' | 'uv' | 'solarRadiation' | 'strikes' | 'aqi';

export type Range = '24h' | '7d' | '30d' | '1y' | 'all';

/** GET /api/history?metric=&range= . For 'rain' and 'strikes' avg is the bucket total. */
export interface History {
	metric: Metric;
	range: Range;
	bucketMs: number;
	points: { time: number; min: number; avg: number; max: number }[];
}

export interface Record_ {
	key: 'highTemp' | 'lowTemp' | 'maxGust' | 'wettestDay' | 'highPressure' | 'lowPressure' | 'maxUv' | 'mostStrikes';
	label: string;
	value: number;
	metric: Metric;
	time: number;
}

/** GET /api/records */
export interface Records {
	since: number | null;
	allTime: Record_[];
	thisYear: Record_[];
}

/** GET /api/station. Never include coordinates, address, or device/station ids. */
export interface StationInfo {
	online: boolean;
	lastObservation: number | null;
	batteryVolts: number | null;
	signalRssi: number | null;
	firmware: string | null;
	since: number | null;
}

/** GET /api/location. A deliberately offset circle, NOT the real position. */
export interface PublicLocation {
	lat: number;
	lon: number;
	radiusM: number;
}

export type AlertKind = 'rain' | 'lightning' | 'wind' | 'freeze' | 'air' | 'nws';

/** POST /api/push/subscribe body. DELETE /api/push/subscribe body is { endpoint }. GET /api/push/key -> { key } */
export interface PushSubscribeRequest {
	subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
	kinds: AlertKind[];
	quietStart: number | null; // local hour 0-23
	quietEnd: number | null;
}

export type Pose = 'grass-flop' | 'trail' | 'tiny-chair' | 'asleep';
export type Outfit = 'none' | 'sweater' | 'sunglasses' | 'raincoat';
export type Setting = 'window' | 'lawn' | 'trail';
export type DayPart = 'night' | 'dawn' | 'day' | 'golden' | 'dusk';

/** What kind of day Poppy is having; picks which activities she cycles through. */
export type Mood =
	| 'nice' | 'breezy' | 'cool' | 'hot' | 'cold' | 'snow' | 'fog' | 'rain'
	| 'storm' | 'rainy-night' | 'poor-air' | 'alert' | 'night';

export interface SceneState {
	dayPart: DayPart;
	condition: Condition;
	windSpeed: number; // m/s
	windDir: number;
	moonPhase: number;
	setting: Setting;
	pose: Pose;
	outfit: Outfit;
	mood: Mood;
}
