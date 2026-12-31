export type UnitSystem = 'us' | 'metric';
export type Kind = 'temp' | 'speed' | 'pressure' | 'rain' | 'rainRate' | 'distance';

export function convert(value: number, kind: Kind, system: UnitSystem): number {
	if (system === 'metric') return kind === 'speed' ? value * 3.6 : value;
	switch (kind) {
		case 'temp': return (value * 9) / 5 + 32;
		case 'speed': return value * 2.236936;
		case 'pressure': return value * 0.02953;
		case 'rain':
		case 'rainRate': return value / 25.4;
		case 'distance': return value * 0.621371;
	}
}

export const unitLabel: Record<UnitSystem, Record<Kind, string>> = {
	us: { temp: '°F', speed: 'mph', pressure: 'inHg', rain: 'in', rainRate: 'in/h', distance: 'mi' },
	metric: { temp: '°C', speed: 'km/h', pressure: 'mb', rain: 'mm', rainRate: 'mm/h', distance: 'km' }
};
