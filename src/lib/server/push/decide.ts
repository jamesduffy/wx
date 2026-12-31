// Pure notification decisions: what happened, is it worth a push, and who should get it.
import type { AirQuality, AlertKind, Current, PushSubscribeRequest, WeatherAlert } from '../../types';

export interface Notice {
	kind: AlertKind;
	title: string;
	body: string;
	tag: string;
	/** seconds the push service should keep trying */
	ttl: number;
	urgent: boolean;
	bypassQuiet: boolean;
}

export interface Cooldowns {
	lastSent(key: string): number | undefined;
	markSent(key: string, time: number): void;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const STALE = 15 * MIN;
/** An alerts list arriving this soon after startup describes what was already in effect. */
const STARTUP = 2 * MIN;

export const LIMITS = {
	lightningKm: 16, // about 10 miles
	gustMs: 13.4, // 30 mph
	freezeC: 0,
	aqi: 101
};

const COOLDOWN: Record<AlertKind, number> = {
	rain: 3 * HOUR,
	lightning: HOUR,
	wind: 6 * HOUR,
	freeze: 12 * HOUR,
	air: 6 * HOUR,
	nws: 3 * HOUR
};

const fahrenheit = (c: number) => Math.round((c * 9) / 5 + 32);
const mph = (ms: number) => Math.round(ms * 2.236936);
const miles = (km: number) => Math.max(1, Math.round(km * 0.621371));

/** Fires when a condition begins. The first reading only records the state. */
class Edge {
	private active: boolean | null = null;

	update(on: boolean, clear: boolean): boolean {
		if (this.active === null) {
			this.active = on;
			return false;
		}
		if (!this.active && on) {
			this.active = true;
			return true;
		}
		if (this.active && clear) this.active = false;
		return false;
	}
}

export class Decider {
	private wind = new Edge();
	private freeze = new Edge();
	private air = new Edge();
	private knownAlerts = new Set<string>();
	private seenAlerts = false;

	constructor(
		private cooldowns: Cooldowns,
		private startedAt: number
	) {}

	onRainStart(e: { time: number }, now: number): Notice[] {
		if (now - e.time > STALE) return [];
		return this.emit(now, 'rain', {
			title: 'Rain is starting',
			body: 'Grab a raincoat.',
			ttl: 30 * 60
		});
	}

	onStrike(e: { time: number; distance: number }, now: number): Notice[] {
		if (now - e.time > STALE || e.distance > LIMITS.lightningKm) return [];
		return this.emit(now, 'lightning', {
			title: 'Lightning nearby',
			body: `A strike about ${miles(e.distance)} mi away. Time to head indoors.`,
			ttl: 15 * 60,
			urgent: true
		});
	}

	onCurrent(c: Current, now: number): Notice[] {
		if (now - c.time > STALE) return [];
		const out: Notice[] = [];
		if (c.windGust !== null && this.wind.update(c.windGust >= LIMITS.gustMs, c.windGust < LIMITS.gustMs * 0.7)) {
			out.push(
				...this.emit(now, 'wind', {
					title: 'High wind',
					body: `Gusts of ${mph(c.windGust)} mph. Hold on to your ears.`,
					ttl: HOUR / 1000
				})
			);
		}
		if (this.freeze.update(c.airTemp <= LIMITS.freezeC, c.airTemp > LIMITS.freezeC + 1.5)) {
			out.push(
				...this.emit(now, 'freeze', {
					title: 'Freezing outside',
					body: `It is ${fahrenheit(c.airTemp)}°F. Sweater weather, and mind the pipes and plants.`,
					ttl: (3 * HOUR) / 1000
				})
			);
		}
		return out;
	}

	onAir(a: AirQuality, now: number): Notice[] {
		if (now - a.time > HOUR) return [];
		if (!this.air.update(a.aqi >= LIMITS.aqi, a.aqi < LIMITS.aqi - 11)) return [];
		return this.emit(now, 'air', {
			title: 'Poor air quality',
			body: `AQI is ${Math.round(a.aqi)}. Indoor day.`,
			ttl: (2 * HOUR) / 1000
		});
	}

	onAlerts(alerts: WeatherAlert[], now: number): Notice[] {
		const seeding = !this.seenAlerts && now - this.startedAt < STARTUP;
		this.seenAlerts = true;
		const out: Notice[] = [];
		for (const alert of alerts) {
			if (this.knownAlerts.has(alert.id)) continue;
			this.knownAlerts.add(alert.id);
			if (seeding || alert.expires <= now) continue;
			const severe = alert.severity === 'Extreme' || alert.severity === 'Severe';
			// NWS re-issues updates under new ids, so cool down per event and severity
			out.push(
				...this.emit(
					now,
					'nws',
					{
						title: alert.event.slice(0, 80),
						body: alert.headline.slice(0, 240),
						ttl: Math.min(12 * 3600, Math.ceil((alert.expires - now) / 1000)),
						urgent: severe,
						bypassQuiet: severe
					},
					`nws:${alert.event}:${alert.severity}`
				)
			);
		}
		return out;
	}

	private emit(
		now: number,
		kind: AlertKind,
		notice: Pick<Notice, 'title' | 'body' | 'ttl'> & Partial<Notice>,
		key: string = kind
	): Notice[] {
		const last = this.cooldowns.lastSent(key);
		if (last !== undefined && now - last < COOLDOWN[kind]) return [];
		this.cooldowns.markSent(key, now);
		return [{ kind, tag: key, urgent: false, bypassQuiet: false, ...notice }];
	}
}

export function localHour(time: number, timeZone: string): number {
	return Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(time));
}

/** Quiet from `start` up to but excluding `end`; may wrap past midnight. Equal hours mean never. */
export function isQuiet(start: number | null, end: number | null, hour: number): boolean {
	if (start === null || end === null || start === end) return false;
	return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export function recipients(
	subs: PushSubscribeRequest[],
	notice: Notice,
	now: number,
	timeZone: string
): PushSubscribeRequest[] {
	const hour = localHour(now, timeZone);
	return subs.filter(
		(s) => s.kinds.includes(notice.kind) && (notice.bypassQuiet || !isQuiet(s.quietStart, s.quietEnd, hour))
	);
}
