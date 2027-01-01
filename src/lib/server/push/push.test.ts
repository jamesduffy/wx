import { createECDH, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Current, PushSubscribeRequest, WeatherAlert } from '../../types';
import { Decider, isQuiet, localHour, recipients, type Cooldowns, type Notice } from './decide';
import { addressKey, clientKey, createLimiter } from './ratelimit';
import { deliver } from './send';
import { Store } from './store';
import { register } from './subscribe';
import { loadKeys } from './vapid';
import { allowedEndpoint, parseSubscribe } from './validate';

const T0 = Date.UTC(2027, 0, 15, 20); // noon in Los Angeles
const MIN = 60_000;
const HOUR = 60 * MIN;

const cooldowns = (): Cooldowns => {
	const map = new Map<string, number>();
	return { lastSent: (k) => map.get(k), markSent: (k, t) => void map.set(k, t) };
};
const current = (time: number, over: Partial<Current> = {}) =>
	({ time, airTemp: 15, windGust: 2, ...over }) as Current;
const alert = (id: string, over: Partial<WeatherAlert> = {}): WeatherAlert => ({
	id,
	event: 'Wind Advisory',
	headline: 'Windy',
	severity: 'Moderate',
	description: '',
	instruction: null,
	expires: T0 + 24 * HOUR,
	...over
});

function keys() {
	const ecdh = createECDH('prime256v1');
	ecdh.generateKeys();
	return { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') };
}
const sub = (over: Partial<PushSubscribeRequest> = {}, id = 'a'): PushSubscribeRequest => ({
	subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: keys() },
	kinds: ['rain', 'nws'],
	quietStart: 22,
	quietEnd: 7,
	...over
});

describe('decisions', () => {
	it('does not fire for conditions that already exist at startup', () => {
		const d = new Decider(cooldowns(), T0);
		expect(d.onCurrent(current(T0, { windGust: 20, airTemp: -3 }), T0)).toEqual([]);
		expect(d.onCurrent(current(T0 + MIN, { windGust: 21, airTemp: -4 }), T0 + MIN)).toEqual([]);
		expect(d.onAir({ time: T0, aqi: 180, pm25: 90, category: 'unhealthy' }, T0)).toEqual([]);
		expect(d.onAlerts([alert('1')], T0 + 1000)).toEqual([]);
		expect(d.onAlerts([alert('1')], T0 + HOUR)).toEqual([]);
	});

	it('fires on a new crossing, with hysteresis and cooldown', () => {
		const d = new Decider(cooldowns(), T0);
		const at = (t: number, gust: number) => d.onCurrent(current(t, { windGust: gust }), t).map((n) => n.kind);
		expect(at(T0, 2)).toEqual([]);
		expect(at(T0 + MIN, 15)).toEqual(['wind']);
		expect(at(T0 + 2 * MIN, 12)).toEqual([]); // not calm enough to re-arm
		expect(at(T0 + 3 * MIN, 16)).toEqual([]);
		expect(at(T0 + 4 * MIN, 2)).toEqual([]);
		expect(at(T0 + 5 * MIN, 16)).toEqual([]); // cooling down
		expect(at(T0 + 7 * HOUR, 2)).toEqual([]);
		expect(at(T0 + 7 * HOUR + MIN, 16)).toEqual(['wind']);
	});

	it('handles rain, lightning, freeze and air', () => {
		const d = new Decider(cooldowns(), T0);
		expect(d.onRainStart({ time: T0 }, T0)).toHaveLength(1);
		expect(d.onRainStart({ time: T0 + HOUR }, T0 + HOUR)).toHaveLength(0);
		expect(d.onRainStart({ time: T0 }, T0 + 5 * HOUR)).toHaveLength(0); // stale
		expect(d.onStrike({ time: T0, distance: 40 }, T0)).toHaveLength(0);
		expect(d.onStrike({ time: T0, distance: 5 }, T0)).toHaveLength(1);
		d.onCurrent(current(T0), T0);
		expect(d.onCurrent(current(T0 + MIN, { airTemp: -0.5 }), T0 + MIN)[0].kind).toBe('freeze');
		d.onAir({ time: T0, aqi: 40, pm25: 9, category: 'good' }, T0);
		expect(d.onAir({ time: T0, aqi: 120, pm25: 40, category: 'sensitive' }, T0)).toHaveLength(1);
	});

	it('notifies each new NWS alert once, and only severe ones bypass quiet hours', () => {
		const d = new Decider(cooldowns(), T0);
		d.onAlerts([], T0);
		const [first] = d.onAlerts([alert('1')], T0 + MIN);
		expect(first.bypassQuiet).toBe(false);
		expect(d.onAlerts([alert('1')], T0 + 2 * MIN)).toEqual([]);
		expect(d.onAlerts([alert('2')], T0 + 3 * MIN)).toEqual([]); // re-issue of the same event
		const [severe] = d.onAlerts([alert('3', { event: 'Flood Warning', severity: 'Severe' })], T0 + 4 * MIN);
		expect(severe.bypassQuiet).toBe(true);
	});

	it('treats a first alert long after startup as new', () => {
		const d = new Decider(cooldowns(), T0);
		expect(d.onAlerts([alert('1')], T0 + HOUR)).toHaveLength(1);
	});

	it('applies quiet hours in the configured time zone', () => {
		expect(localHour(T0, 'America/Los_Angeles')).toBe(12);
		expect([21, 22, 3, 7].map((h) => isQuiet(22, 7, h))).toEqual([false, true, true, false]);
		expect(isQuiet(5, 5, 5)).toBe(false);
		const night = T0 + 11 * HOUR; // 23:00
		const notice = { kind: 'nws', bypassQuiet: false } as Notice;
		expect(recipients([sub()], notice, night, 'America/Los_Angeles')).toHaveLength(0);
		expect(recipients([sub()], { ...notice, bypassQuiet: true }, night, 'America/Los_Angeles')).toHaveLength(1);
		expect(recipients([sub()], { ...notice, kind: 'air' }, T0, 'America/Los_Angeles')).toHaveLength(0);
	});
});

describe('validation and storage', () => {
	it('allows only https push services', () => {
		for (const ok of [
			'https://fcm.googleapis.com/fcm/send/x',
			'https://updates.push.services.mozilla.com/wpush/v2/x',
			'https://web.push.apple.com/x',
			'https://wns2-by3p.notify.windows.com/w/?token=x'
		])
			expect(allowedEndpoint(ok), ok).toBe(true);
		for (const bad of [
			'http://fcm.googleapis.com/x',
			'https://localhost/x',
			'https://169.254.169.254/x',
			'https://evil.com/x',
			'https://fcm.googleapis.com.evil.com/x',
			'https://evilpush.apple.com/x',
			'https://fcm.googleapis.com:8443/x',
			'https://user@fcm.googleapis.com/x',
			'https://evil.com\\@fcm.googleapis.com/x',
			'https://fcm%2egoogleapis.com/x',
			'https://fcm.googleapis.com/fcm/send/x?1',
			'https://fcm.googleapis.com/fcm/send/x?',
			'https://web.push.apple.com/x?a=b',
			'https://updates.push.services.mozilla.com/wpush/v2/x?',
			'https://FCM.googleapis.com/x',
			'https://fcm.googleapis.com:443/x',
			'https://fcm.googleapis.com/x/',
			'https://fcm.googleapis.com//x',
			'https://fcm.googleapis.com/a/../x',
			'https://fcm.googleapis.com/%78'
		])
			expect(allowedEndpoint(bad), bad).toBe(false);
	});

	it('parses strictly', () => {
		expect(parseSubscribe({ ...sub(), extra: 1 })).not.toHaveProperty('extra');
		expect(parseSubscribe({ ...sub(), kinds: ['rain', 'nope'] })).toBeNull();
		expect(parseSubscribe({ ...sub(), kinds: [] })).toBeNull();
		expect(parseSubscribe({ ...sub(), quietStart: 24 })).toBeNull();
		expect(parseSubscribe({ ...sub(), quietEnd: null })).toBeNull();
		const bad = sub();
		bad.subscription.keys.auth = 'short';
		expect(parseSubscribe(bad)).toBeNull();
		expect(parseSubscribe(null)).toBeNull();
	});

	it('stores with a cap', () => {
		const store = new Store(':memory:');
		const a = sub({}, 'a');
		expect(store.upsert(a, { max: 1 })).toBe(true);
		expect(store.upsert(sub({}, 'b'), { max: 1 })).toBe(false);
		expect(store.upsert({ ...a, kinds: ['air'] }, { max: 1 })).toBe(true);
		expect(store.all()[0].kinds).toEqual(['air']);
		store.remove(sub({}, 'a').subscription.endpoint);
		expect(store.all()).toEqual([]);
	});

	it('reports each delivery outcome', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const report = vi.fn();
		const send = vi.fn(async (s: { endpoint: string }) => {
			const code = Number(s.endpoint.split('/').pop());
			if (code !== 201) throw Object.assign(new Error('x'), { statusCode: code || undefined });
			return {} as never;
		});
		const subs = [201, 410, 403, 0].map((c) => sub({}, String(c)));
		await deliver({ ttl: 60 } as Notice, subs, { publicKey: '', privateKey: '' }, 'https://x', report, send);
		expect(report.mock.calls.map(([e, status]) => [e.split('/').pop(), status])).toEqual(
			expect.arrayContaining([['201', null], ['410', 410], ['403', 403], ['0', 0]])
		);
		vi.restoreAllMocks();
	});

	it('limits new subscriptions per day', () => {
		const store = new Store(':memory:');
		const add = (id: string, now: number) => store.upsert(sub({}, id), { perDay: 2, now });
		expect([add('a', T0), add('b', T0 + HOUR), add('c', T0 + 2 * HOUR)]).toEqual([true, true, false]);
		store.remove(sub({}, 'a').subscription.endpoint); // leaving does not hand the allowance back
		expect(add('c', T0 + 3 * HOUR)).toBe(false);
		expect(add('c', T0 + 24 * HOUR + 1)).toBe(true);
	});

	it('keeps one subscription per device', () => {
		const store = new Store(':memory:');
		const a = sub({}, 'a');
		const moved = { ...a, subscription: { ...a.subscription, endpoint: 'https://fcm.googleapis.com/wp/a' } };
		store.upsert(a, { max: 1 });
		expect(store.upsert(moved, { max: 1 })).toBe(true);
		expect(store.all().map((s) => s.subscription.endpoint)).toEqual([moved.subscription.endpoint]);
	});

	it('prunes gone and repeatedly failing subscriptions', () => {
		const store = new Store(':memory:');
		const add = (id: string) => {
			const s = sub({}, id);
			store.upsert(s);
			return s.subscription.endpoint;
		};
		const left = () => store.all().length;

		store.report(add('gone'), 410);
		store.report(add('gone'), 404);
		expect(left()).toBe(0);

		for (const status of [400, 403]) {
			const e = add(String(status));
			store.report(e, status);
			store.report(e, status);
			store.report(e, null); // success starts the count again
			store.report(e, status);
			store.report(e, status);
			expect(left()).toBe(1);
			store.report(e, status);
			expect(left()).toBe(0);
		}

		const e = add('flaky');
		for (let i = 0; i < 20; i++) store.report(e, 429);
		for (let i = 0; i < 9; i++) store.report(e, i % 2 ? 500 : 0);
		expect(left()).toBe(1);
		store.report(e, 503);
		expect(left()).toBe(0);
	});

	it('stores a subscription only after the push service accepts it', async () => {
		const store = new Store(':memory:');
		const options = { keys: { publicKey: '', privateKey: '' }, subject: 'https://x', welcome: true, max: 2 };
		const ok = vi.fn(async () => ({}) as never);
		const fail = (statusCode?: number) =>
			vi.fn(async () => {
				throw Object.assign(new Error('x'), { statusCode });
			});

		const a = sub({}, 'a');
		for (const status of [400, 403, 404, 410]) expect(await register(store, a, options, fail(status))).toBe('rejected');
		for (const status of [429, 500, undefined])
			expect(await register(store, a, options, fail(status))).toBe('unavailable');
		expect(store.all()).toEqual([]);

		expect(await register(store, a, options, ok)).toBe('stored');
		expect(ok).toHaveBeenCalledOnce();
		// new choices for the same keys send nothing; new keys are checked again
		expect(await register(store, { ...a, kinds: ['air'] }, options, ok)).toBe('stored');
		expect(ok).toHaveBeenCalledOnce();
		expect(await register(store, sub({}, 'a'), options, fail(403))).toBe('rejected');
		expect(store.all()[0].subscription.keys).toEqual(a.subscription.keys);

		expect(await register(store, sub({}, 'b'), options, ok)).toBe('stored');
		ok.mockClear();
		expect(await register(store, sub({}, 'c'), options, ok)).toBe('full');
		expect(ok).not.toHaveBeenCalled();

		const quiet = new Store(':memory:'); // mock mode
		expect(await register(quiet, a, { ...options, welcome: false }, ok)).toBe('stored');
		expect(ok).not.toHaveBeenCalled();
	});

	it('limits by the trusted client address, grouping IPv6 by /64', () => {
		const event = (address: string) => ({
			getClientAddress: () => address,
			request: new Request('https://x', { headers: { 'cf-connecting-ip': '9.9.9.9' } })
		});
		expect(clientKey(event('203.0.113.5'))).toBe('203.0.113.5');
		expect(addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
		expect(addressKey('2001:0DB8:0001:0002::1')).toBe('2001:db8:1:2::/64');
		expect(addressKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
		expect(addressKey('::1')).toBe('0:0:0:0::/64');
		expect(addressKey('fe80::1%en0')).toBe('fe80:0:0:0::/64');
		expect(addressKey('::ffff:192.0.2.1')).toBe('192.0.2.1');
		expect(addressKey('2001:db8:1:3::1')).not.toBe(addressKey('2001:db8:1:2::1'));
		const broken = {
			getClientAddress: () => {
				throw new Error('header missing');
			}
		};
		expect(clientKey(broken)).toBe('unknown');
	});

	it('generates keys once and builds a real encrypted request', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'wx-push-'));
		const vapid = loadKeys(dir, null, null);
		expect(loadKeys(dir, null, null)).toEqual(vapid);

		// stop at the network boundary
		const request = vi.spyOn(https, 'request').mockImplementation(((options: unknown, done: (r: unknown) => void) => {
			const response = Object.assign(new EventEmitter(), { statusCode: 201, headers: {} });
			return Object.assign(new EventEmitter(), {
				write: () => {},
				end: () => (done(response), response.emit('end'))
			});
		}) as never);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const notice = { title: 't', body: 'b', tag: 'x', ttl: 60, urgent: true } as Notice;
		await deliver(notice, [sub()], vapid, 'https://wx.duffy.xyz', () => {});
		expect(warn).not.toHaveBeenCalled();
		expect(request).toHaveBeenCalledOnce();
		expect(request.mock.calls[0][0]).toMatchObject({ hostname: 'fcm.googleapis.com', headers: { TTL: 60, Urgency: 'high' } });
		vi.restoreAllMocks();
		rmSync(dir, { recursive: true });
	});

	it('rate limits per key', () => {
		const allow = createLimiter(2, 1000);
		expect([allow('a', 0), allow('a', 1), allow('a', 2), allow('b', 2), allow('a', 1001)]).toEqual([
			true, true, false, true, true
		]);
	});
});
