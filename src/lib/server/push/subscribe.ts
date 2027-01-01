import { sendNotification } from 'web-push';
import type { PushSubscribeRequest } from '../../types';
import { config } from '../config';
import type { Store } from './store';
import type { VapidKeys } from './vapid';

/** Mock mode sends nothing unless asked to. */
export const pushEnabled = () => !config.mock || process.env.PUSH_IN_MOCK === '1';

export type Registration = 'stored' | 'full' | 'rejected' | 'unavailable';

/**
 * Stores a subscription once the push service has accepted a confirmation message for it,
 * so made-up endpoints cannot fill the list. Changing the choices of a known one sends nothing.
 */
export async function register(
	store: Store,
	request: PushSubscribeRequest,
	options: { keys: VapidKeys; subject: string; welcome: boolean; max?: number; perDay?: number },
	send: typeof sendNotification = sendNotification
): Promise<Registration> {
	const { endpoint, keys } = request.subscription;
	const known = store.keysFor(endpoint);
	const unchanged = known?.p256dh === keys.p256dh && known.auth === keys.auth;

	if (options.welcome && !unchanged) {
		if (!known && store.full(options)) return 'full';
		const payload = JSON.stringify({
			title: 'Duffy WX notifications are on',
			body: "I'll let you know when the weather turns.",
			tag: 'welcome',
			url: '/'
		});
		try {
			await send(request.subscription, payload, {
				vapidDetails: { subject: options.subject, ...options.keys },
				TTL: 3600,
				timeout: 10_000
			});
		} catch (error) {
			const status = (error as { statusCode?: number }).statusCode;
			const refused = status !== undefined && status >= 400 && status < 500 && status !== 429;
			return refused ? 'rejected' : 'unavailable';
		}
	}
	return store.upsert(request, options) ? 'stored' : 'full';
}
