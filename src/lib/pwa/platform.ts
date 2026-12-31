import { browser } from '$app/env';

export interface InstallEvent extends Event {
	prompt(): Promise<unknown>;
}

export const isIos = () =>
	/iPad|iPhone|iPod/.test(navigator.userAgent) ||
	// iPadOS presents itself as a Mac
	(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isStandalone = () =>
	matchMedia('(display-mode: standalone)').matches ||
	(navigator as Navigator & { standalone?: boolean }).standalone === true;

// The browser may offer installation before the prompt component mounts, so capture it at load.
let deferred: InstallEvent | null = null;
const listeners = new Set<(e: InstallEvent | null) => void>();
const set = (e: InstallEvent | null) => {
	deferred = e;
	for (const listener of listeners) listener(e);
};

if (browser) {
	addEventListener('beforeinstallprompt', (e) => {
		e.preventDefault();
		set(e as InstallEvent);
	});
	addEventListener('appinstalled', () => set(null));
}

export function onInstallable(listener: (e: InstallEvent | null) => void) {
	listeners.add(listener);
	listener(deferred);
	return () => void listeners.delete(listener);
}

export const clearInstallable = () => set(null);
