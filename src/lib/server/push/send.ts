import { sendNotification } from 'web-push';
import type { PushSubscribeRequest } from '../../types';
import type { Notice } from './decide';
import type { VapidKeys } from './vapid';

const BATCH = 20;

export async function deliver(
	notice: Notice,
	subs: PushSubscribeRequest[],
	keys: VapidKeys,
	subject: string,
	report: (endpoint: string, status: number | null) => void,
	send: typeof sendNotification = sendNotification
): Promise<void> {
	const payload = JSON.stringify({ title: notice.title, body: notice.body, tag: notice.tag, url: '/' });
	const options = {
		vapidDetails: { subject, ...keys },
		TTL: notice.ttl,
		urgency: notice.urgent ? ('high' as const) : ('normal' as const),
		timeout: 10_000
	};
	for (let i = 0; i < subs.length; i += BATCH) {
		await Promise.all(
			subs.slice(i, i + BATCH).map(async ({ subscription }) => {
				try {
					await send(subscription, payload, options);
					report(subscription.endpoint, null);
				} catch (error) {
					const status = (error as { statusCode?: number }).statusCode;
					report(subscription.endpoint, status ?? 0);
					// endpoints are secrets: log the status only
					if (status !== 404 && status !== 410) {
						console.warn(`[push] delivery failed (${status ?? (error as Error).message})`);
					}
				}
			})
		);
	}
}
