import { error, type RequestHandler } from '@sveltejs/kit';
import { config } from '#lib/server/config.ts';
import { readJson } from '#lib/server/push/http.ts';
import { getStore } from '#lib/server/push/store.ts';
import { pushEnabled, register } from '#lib/server/push/subscribe.ts';
import { allowedEndpoint, parseSubscribe } from '#lib/server/push/validate.ts';
import { vapidKeys } from '#lib/server/push/vapid.ts';

export const POST: RequestHandler = async (event) => {
	const request = parseSubscribe(await readJson(event));
	if (!request) error(400, 'Invalid subscription');
	const result = await register(getStore(config.dataDir), request, {
		keys: vapidKeys(),
		subject: config.vapidSubject,
		welcome: pushEnabled()
	});
	if (result === 'full') error(503, 'Subscriptions are full');
	if (result === 'rejected') error(422, 'The push service did not accept this subscription');
	if (result === 'unavailable') error(503, 'The push service could not be reached');
	return new Response(null, { status: 204 });
};

export const DELETE: RequestHandler = async (event) => {
	const body = (await readJson(event)) as { endpoint?: unknown } | null;
	if (!allowedEndpoint(body?.endpoint)) error(400, 'Invalid endpoint');
	getStore(config.dataDir).remove(body!.endpoint as string);
	return new Response(null, { status: 204 });
};
