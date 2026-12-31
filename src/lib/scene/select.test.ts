import { describe, expect, it } from 'vitest';
import type { AirQuality, Current, Snapshot, WeatherAlert } from '../types';
import { dayPartFor, sceneFor } from './select';

const NOW = 1_750_000_000_000;

const current = (over: Partial<Current> = {}): Current => ({
	time: NOW, airTemp: 19, feelsLike: 19, humidity: 70, dewPoint: 12, wetBulb: 15, deltaT: 4,
	airDensity: 1.2, pressure: 1015, pressureTrend: 'steady', windAvg: 1.5, windGust: 3,
	windLull: 0.5, windDir: 270, rainRate: 0, rainToday: 0, rainYesterday: 0, uv: 4,
	solarRadiation: 500, illuminance: 50000, strikesLastHour: 0, lastStrikeTime: null,
	lastStrikeDistance: null, ...over
});

const air = (aqi: number): AirQuality => ({ time: NOW, aqi, pm25: 10, category: 'good' });
const alert = (over: Partial<WeatherAlert> = {}): WeatherAlert => ({
	id: 'a', event: 'Wind Advisory', headline: '', severity: 'Moderate', description: '',
	instruction: null, expires: NOW + 3_600_000, ...over
});

function snap(over: Partial<Snapshot> = {}, sunAltitude = 40): Snapshot {
	return {
		generatedAt: NOW,
		current: current(),
		forecast: { fetchedAt: NOW, condition: 'clear', hourly: [], daily: [] },
		air: air(30),
		alerts: [],
		sunMoon: { sunrise: 0, sunset: 0, solarNoon: NOW + 1, sunAltitude, moonPhase: 0.3, moonIllumination: 0.5 },
		mock: true,
		...over
	};
}
const sky = (condition: NonNullable<Snapshot['forecast']>['condition']) => ({
	forecast: { fetchedAt: NOW, condition, hourly: [], daily: [] }
});

describe('sceneFor', () => {
	it('flops on the grass when it is nice and mild', () => {
		expect(sceneFor(snap())).toMatchObject({ setting: 'lawn', pose: 'grass-flop', outfit: 'none', condition: 'clear', dayPart: 'day', moonPhase: 0.3 });
	});

	it('walks the trail when breezy, or cool and dry', () => {
		expect(sceneFor(snap({ current: current({ windAvg: 6 }) })).pose).toBe('trail');
		expect(sceneFor(snap({ current: current({ airTemp: 13, feelsLike: 13, humidity: 40 }) })).pose).toBe('trail');
	});

	it('dresses for the temperature', () => {
		expect(sceneFor(snap({ current: current({ feelsLike: 5 }) })).outfit).toBe('sweater');
		expect(sceneFor(snap({ current: current({ feelsLike: 30 }) })).outfit).toBe('sunglasses');
		expect(sceneFor(snap({ current: current({ feelsLike: 30 }), ...sky('cloudy') })).outfit).toBe('none');
	});

	it('plays outside in her raincoat by day and watches from the chair on a rainy night', () => {
		expect(sceneFor(snap({ current: current({ rainRate: 0.2 }) }))).toMatchObject({ condition: 'drizzle', mood: 'rain', outfit: 'raincoat' });
		expect(sceneFor(snap({ current: current({ rainRate: 4 }) }))).toMatchObject({ condition: 'rain', mood: 'rain', setting: 'lawn' });
		expect(sceneFor(snap({ current: current({ rainRate: 4 }) }, -20))).toMatchObject({ mood: 'rainy-night', pose: 'tiny-chair', setting: 'window' });
	});

	it('gives each kind of day its own mood', () => {
		const mood = (over: Parameters<typeof snap>[0], alt?: number) => sceneFor(snap(over, alt)).mood;
		expect(mood({})).toBe('nice');
		expect(mood({ current: current({ windAvg: 6 }) })).toBe('breezy');
		expect(mood({ current: current({ feelsLike: 30 }) })).toBe('hot');
		expect(mood({ current: current({ feelsLike: 4 }) })).toBe('cold');
		expect(mood(sky('snow'))).toBe('snow');
		expect(mood(sky('fog'))).toBe('fog');
		expect(mood({ air: air(160) })).toBe('poor-air');
		expect(mood({ alerts: [alert()] })).toBe('alert');
		expect(mood(sky('storm'))).toBe('storm');
		expect(mood({}, -20)).toBe('night');
	});

	it('calls it a storm on recent, nearby lightning only', () => {
		const near = current({ lastStrikeTime: NOW - 60_000, lastStrikeDistance: 8 });
		const far = current({ lastStrikeTime: NOW - 60_000, lastStrikeDistance: 35 });
		const old = current({ lastStrikeTime: NOW - 3_600_000, lastStrikeDistance: 8 });
		expect(sceneFor(snap({ current: near })).condition).toBe('storm');
		expect(sceneFor(snap({ current: far })).condition).toBe('clear');
		expect(sceneFor(snap({ current: old })).condition).toBe('clear');
	});

	it('stays indoors in poor air, with a hazy sky', () => {
		expect(sceneFor(snap({ air: air(160) }))).toMatchObject({ condition: 'haze', setting: 'window', pose: 'tiny-chair' });
	});

	it('sleeps at night', () => {
		expect(sceneFor(snap({}, -20))).toMatchObject({ dayPart: 'night', pose: 'asleep', setting: 'window' });
	});

	it('follows the priority order', () => {
		// alert beats drizzle
		expect(sceneFor(snap({ alerts: [alert()], current: current({ rainRate: 0.2 }) })).setting).toBe('window');
		// rain beats air quality
		expect(sceneFor(snap({ air: air(160), current: current({ rainRate: 4 }) })).mood).toBe('rain');
		// night beats temperature
		expect(sceneFor(snap({ current: current({ feelsLike: 2 }) }, -20)).pose).toBe('asleep');
		// temperature beats wind
		expect(sceneFor(snap({ current: current({ feelsLike: 30, windAvg: 7 }) })).outfit).toBe('sunglasses');
	});

	it('ignores expired and minor alerts', () => {
		for (const a of [alert({ expires: NOW - 1 }), alert({ severity: 'Minor' })]) {
			expect(sceneFor(snap({ alerts: [a] })).pose).toBe('grass-flop');
		}
	});

	it('copes with no data at all', () => {
		expect(sceneFor(snap({ current: null, forecast: null, air: null }))).toMatchObject({ condition: 'clear', pose: 'grass-flop', windSpeed: 0 });
	});
});

describe('dayPartFor', () => {
	it('splits the day by sun altitude and side of noon', () => {
		expect(dayPartFor(-10, 0, 1)).toBe('night');
		expect(dayPartFor(-3, 0, 1)).toBe('dawn');
		expect(dayPartFor(-3, 2, 1)).toBe('dusk');
		expect(dayPartFor(6, 2, 1)).toBe('golden');
		expect(dayPartFor(30, 0, 1)).toBe('day');
	});
});
