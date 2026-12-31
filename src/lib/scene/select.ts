import type { Condition, DayPart, Mood, Outfit, Pose, SceneState, Setting, Snapshot } from '../types';

/* Thresholds, metric (see types.ts). */
const COLD_C = 10; // 50 F
const HOT_C = 26; // 79 F
const COOL_C = 16; // 61 F
const DRY_HUMIDITY = 60;
const BREEZY_AVG = 4.5; // 10 mph
const BREEZY_GUST = 9; // 20 mph
const POOR_AQI = 100;
const STORM_RECENT_MS = 30 * 60_000;
const STORM_NEAR_KM = 16;
const DOWNPOUR_MMH = 0.5;

export function dayPartFor(sunAltitude: number, now: number, solarNoon: number): DayPart {
	if (sunAltitude < -6) return 'night';
	if (sunAltitude < 2) return now < solarNoon ? 'dawn' : 'dusk';
	if (sunAltitude < 10) return 'golden';
	return 'day';
}

/** What the sky is doing. The station's own rain gauge and lightning sensor beat the forecast. */
function conditionFor(snapshot: Snapshot, now: number): Condition {
	const c = snapshot.current;
	let condition: Condition = snapshot.forecast?.condition ?? 'clear';
	if (c) {
		const struck =
			c.lastStrikeTime !== null &&
			now - c.lastStrikeTime < STORM_RECENT_MS &&
			(c.lastStrikeDistance ?? Infinity) <= STORM_NEAR_KM;
		if (struck) return 'storm';
		if (c.rainRate !== null && c.rainRate > 0 && condition !== 'storm' && condition !== 'snow') {
			condition = c.rainRate < DOWNPOUR_MMH ? 'drizzle' : 'rain';
		}
	}
	const poorAir = (snapshot.air?.aqi ?? 0) > POOR_AQI;
	if (poorAir && !['rain', 'drizzle', 'storm', 'snow'].includes(condition)) return 'haze';
	return condition;
}

/** `pose` and `outfit` are also the still frame used for share cards and reduced motion. */
type Look = { mood: Mood; setting: Setting; pose: Pose; outfit: Outfit };
const look = (mood: Mood, setting: Setting, pose: Pose, outfit: Outfit = 'none'): Look => ({ mood, setting, pose, outfit });

export function sceneFor(snapshot: Snapshot, now: number = snapshot.generatedAt): SceneState {
	const c = snapshot.current;
	const { sunAltitude, solarNoon, moonPhase } = snapshot.sunMoon;
	const dayPart = dayPartFor(sunAltitude, now, solarNoon);
	const condition = conditionFor(snapshot, now);
	const night = dayPart === 'night';
	const indoors = (mood: Mood) => look(mood, 'window', night ? 'asleep' : 'tiny-chair');

	// Minor and unclassified notices are too routine to keep her in.
	const alert = snapshot.alerts.some(
		(a) => a.expires > now && ['Extreme', 'Severe', 'Moderate'].includes(a.severity)
	);
	const sunny = dayPart === 'day' && (condition === 'clear' || condition === 'partly-cloudy');

	const choose = (): Look => {
		// Priority: official alert, storm, rain, air quality, night, temperature, wind, default.
		if (alert) return indoors('alert');
		if (condition === 'storm') return indoors('storm');
		if (condition === 'rain' || condition === 'drizzle') {
			return night ? look('rainy-night', 'window', 'tiny-chair') : look('rain', 'lawn', 'trail', 'raincoat');
		}
		if ((snapshot.air?.aqi ?? 0) > POOR_AQI) return indoors('poor-air');
		if (night) return look('night', 'window', 'asleep');
		if (condition === 'snow') return look('snow', 'lawn', 'trail', 'sweater');
		const feels = c ? (c.feelsLike ?? c.airTemp) : null;
		if (feels !== null && feels < COLD_C) return look('cold', 'trail', 'trail', 'sweater');
		if (feels !== null && feels >= HOT_C && sunny) return look('hot', 'lawn', 'grass-flop', 'sunglasses');
		if (c && ((c.windAvg ?? 0) >= BREEZY_AVG || (c.windGust ?? 0) >= BREEZY_GUST)) return look('breezy', 'trail', 'trail');
		if (condition === 'fog') return look('fog', 'trail', 'trail');
		if (c && c.airTemp < COOL_C && c.humidity !== null && c.humidity < DRY_HUMIDITY) return look('cool', 'trail', 'trail');
		return look('nice', 'lawn', 'grass-flop');
	};

	return {
		dayPart,
		condition,
		windSpeed: c?.windAvg ?? 0,
		windDir: c?.windDir ?? 270,
		moonPhase,
		...choose()
	};
}
