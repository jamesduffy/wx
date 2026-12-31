// Listens on `bus` and sends web push. Decision logic lives in ./push/decide.
import { bus } from './bus';
import { getSnapshot } from './collector';
import { config } from './config';
import { Decider, recipients, type Notice } from './push/decide';
import { deliver } from './push/send';
import { pushEnabled } from './push/subscribe';
import { getStore } from './push/store';
import { vapidKeys } from './push/vapid';

let started = false;

export function startNotifier(): void {
	if (started) return;
	if (!pushEnabled()) return;
	started = true;

	try {
		const store = getStore(config.dataDir);
		const keys = vapidKeys();
		const decider = new Decider(store, Date.now());

		const dispatch = async (notices: Notice[]) => {
			for (const notice of notices) {
				const subs = recipients(store.all(), notice, Date.now(), config.timeZone);
				await deliver(notice, subs, keys, config.vapidSubject, (e, status) => store.report(e, status));
			}
		};
		// a notification problem must never take down the collector that emitted the event
		const handle = (decide: () => Notice[]) => {
			try {
				dispatch(decide()).catch((error) => console.error('[push]', (error as Error).message));
			} catch (error) {
				console.error('[push]', (error as Error).message);
			}
		};

		// the collector may already have data: record what is in effect so it is not announced
		const { current, air, alerts } = getSnapshot();
		if (current) decider.onCurrent(current, Date.now());
		if (air) decider.onAir(air, Date.now());
		if (alerts.length) decider.onAlerts(alerts, Date.now());

		bus.on('rainStart', (e) => handle(() => decider.onRainStart(e, Date.now())));
		bus.on('strike', (e) => handle(() => decider.onStrike(e, Date.now())));
		bus.on('current', (e) => handle(() => decider.onCurrent(e, Date.now())));
		bus.on('air', (e) => handle(() => decider.onAir(e, Date.now())));
		bus.on('alerts', (e) => handle(() => decider.onAlerts(e, Date.now())));
	} catch (error) {
		console.error('[push] notifier disabled:', (error as Error).message);
	}
}
