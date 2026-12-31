import { json } from '@sveltejs/kit';
import { vapidKeys } from '#lib/server/push/vapid.ts';

export const GET = () => json({ key: vapidKeys().publicKey }, { headers: { 'cache-control': 'no-store' } });
