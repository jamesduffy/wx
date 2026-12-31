import { createHash } from 'node:crypto';
import type { WeatherAlert } from '../types';
import { getJson } from './http';

/**
 * Removes anything coordinate-like from alert text: LAT...LON polygons, storm motion
 * locations, and decimal degrees.
 */
export function cleanText(text: unknown): string {
	return String(text ?? '')
		.replace(/(LAT\.\.\.LON|TIME\.\.\.MOT\.\.\.LOC)[\sA-Z0-9]*?(?=\n\s*\n|\n[^\d\s]|$)/g, '')
		.replace(/-?\d{1,3}\.\d{3,}/g, '')
		.trim();
}

const SEVERITIES: WeatherAlert['severity'][] = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];

/** Allow-list mapping: no geometry, area lists, zone codes or upstream ids. */
export function parseAlerts(body: unknown, now = Date.now()): WeatherAlert[] {
	const features = (body as { features?: { properties?: Record<string, any> }[] })?.features;
	if (!Array.isArray(features)) throw new Error('alert response without features');
	const out: WeatherAlert[] = [];
	for (const { properties: p } of features) {
		if (!p || p.status !== 'Actual' || p.messageType === 'Cancel') continue;
		const expires = Date.parse(p.ends ?? p.expires);
		if (!(expires > now)) continue;
		out.push({
			id: createHash('sha256').update(String(p.id)).digest('hex').slice(0, 16),
			event: cleanText(p.event),
			headline: cleanText(p.headline ?? p.event),
			severity: SEVERITIES.includes(p.severity) ? p.severity : 'Unknown',
			description: cleanText(p.description),
			instruction: p.instruction ? cleanText(p.instruction) : null,
			expires
		});
	}
	return out.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
}

export async function fetchAlerts(lat: number, lon: number, userAgent: string): Promise<WeatherAlert[]> {
	const body = await getJson('nws alerts', `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, {
		'User-Agent': userAgent,
		Accept: 'application/geo+json'
	});
	return parseAlerts(body);
}
