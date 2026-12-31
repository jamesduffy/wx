import { createHmac, randomBytes } from 'node:crypto';
import type { PublicLocation } from '../types';

export const PUBLIC_RADIUS_M = 400;

/** Obviously generic point used when there is no real station. */
export const PLACEHOLDER = { lat: 40, lon: -120 };

/**
 * The public circle's center: the true point moved by a bearing and distance derived from a secret.
 * The distance is 35–80 % of the radius, so the true point is inside the circle but never central.
 */
export function offsetLocation(lat: number, lon: number, secret: string): PublicLocation {
	const digest = createHmac('sha256', secret).update('wx-location-offset-v1').digest();
	const bearing = (digest.readUInt32BE(0) / 2 ** 32) * 2 * Math.PI;
	const distance = PUBLIC_RADIUS_M * (0.35 + 0.45 * (digest.readUInt32BE(4) / 2 ** 32));
	const dLat = (distance * Math.cos(bearing)) / 111_320;
	const dLon = (distance * Math.sin(bearing)) / (111_320 * Math.cos((lat * Math.PI) / 180));
	const round = (v: number) => Math.round(v * 1e5) / 1e5;
	return { lat: round(lat + dLat), lon: round(lon + dLon), radiusM: PUBLIC_RADIUS_M };
}

export const newSecret = () => randomBytes(32).toString('hex');
