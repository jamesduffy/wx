import { getContext, setContext } from 'svelte';
import type { UnitSystem } from '../units';

const KEY = Symbol('settings');

/** Per-request settings (context, so SSR never shares state between visitors). */
export class Settings {
	units: UnitSystem = $state('us');
	timeZone: string;
	constructor(units: UnitSystem, timeZone: string) {
		this.units = units;
		this.timeZone = timeZone;
	}
	setUnits(units: UnitSystem) {
		this.units = units;
		document.cookie = `units=${units}; path=/; max-age=31536000; SameSite=Lax`;
	}
}

export const provideSettings = (s: Settings) => setContext(KEY, s);
export const useSettings = () => getContext<Settings>(KEY);
