<script lang="ts">
	import { onMount } from 'svelte';
	import type { AlertKind } from '#lib/types.ts';
	import { isIos, isStandalone } from './platform';
	import { currentSubscription, loadPrefs, remove, save } from './push-client';

	const KINDS: { kind: AlertKind; label: string; detail: string }[] = [
		{ kind: 'rain', label: 'Rain starting', detail: 'When the first drops hit the station' },
		{ kind: 'lightning', label: 'Lightning nearby', detail: 'Strikes within about 10 miles' },
		{ kind: 'wind', label: 'High wind', detail: 'Gusts of 30 mph or more' },
		{ kind: 'freeze', label: 'Freeze', detail: 'Temperature reaches 32°F' },
		{ kind: 'air', label: 'Poor air', detail: 'AQI over 100' },
		{ kind: 'nws', label: 'Weather Service alerts', detail: 'Severe ones ignore quiet hours' }
	];
	const HOURS = Array.from({ length: 24 }, (_, h) => ({
		value: h,
		label: `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
	}));

	const uid = $props.id();
	let status = $state<'loading' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'>('loading');
	let kinds = $state<AlertKind[]>(['rain', 'nws']);
	let quiet = $state(true);
	let quietStart = $state(22);
	let quietEnd = $state(7);
	let busy = $state(false);
	let message = $state('');

	onMount(async () => {
		const prefs = loadPrefs();
		if (prefs) {
			kinds = prefs.kinds;
			quiet = prefs.quietStart !== null;
			quietStart = prefs.quietStart ?? 22;
			quietEnd = prefs.quietEnd ?? 7;
		}
		if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
			status = isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
			return;
		}
		if (Notification.permission === 'denied') {
			status = 'denied';
			return;
		}
		try {
			const on = prefs && Notification.permission === 'granted' && (await currentSubscription());
			status = on ? 'on' : 'off';
		} catch {
			status = 'off';
		}
	});

	const prefs = () => ({
		kinds: $state.snapshot(kinds),
		quietStart: quiet ? quietStart : null,
		quietEnd: quiet ? quietEnd : null
	});

	async function run(task: () => Promise<void>) {
		busy = true;
		message = '';
		try {
			await task();
		} catch (error) {
			message = error instanceof Error ? error.message : 'Something went wrong.';
		} finally {
			busy = false;
		}
	}

	const submit = () =>
		run(async () => {
			// ask before any other await: Safari only allows this directly from a tap
			const permission = await Notification.requestPermission();
			if (permission !== 'granted') {
				if (permission === 'denied') status = 'denied';
				return;
			}
			await save(prefs());
			message = status === 'on' ? 'Saved.' : 'Notifications are on.';
			status = 'on';
		});

	const turnOff = () =>
		run(async () => {
			await remove();
			status = 'off';
			message = 'Notifications are off.';
		});
</script>

<section class="notify" aria-labelledby="{uid}-title">
	<h2 id="{uid}-title">Notifications</h2>

	{#if status === 'loading'}
		<p class="hint">Checking this device…</p>
	{:else if status === 'ios-install'}
		<p>
			On iPhone and iPad, add this site to your Home Screen first: tap <strong>Share</strong>, then
			<strong>Add to Home Screen</strong>. Open it from the new icon to turn on notifications.
		</p>
	{:else if status === 'unsupported'}
		<p>This browser does not support web notifications.</p>
	{:else if status === 'denied'}
		<p>Notifications are blocked for this site. Allow them in your browser or device settings, then reload.</p>
	{:else}
		<form onsubmit={(e) => (e.preventDefault(), submit())}>
			<fieldset disabled={busy}>
				<legend class="hint">Tell me about</legend>
				{#each KINDS as option (option.kind)}
					<label class="row">
						<input type="checkbox" value={option.kind} bind:group={kinds} />
						<span>{option.label}<small>{option.detail}</small></span>
					</label>
				{/each}

				<label class="row">
					<input type="checkbox" bind:checked={quiet} />
					<span>Quiet hours<small>Station local time</small></span>
				</label>
				{#if quiet}
					<div class="hours">
						<label>
							From
							<select bind:value={quietStart}>
								{#each HOURS as h (h.value)}<option value={h.value}>{h.label}</option>{/each}
							</select>
						</label>
						<label>
							to
							<select bind:value={quietEnd}>
								{#each HOURS as h (h.value)}<option value={h.value}>{h.label}</option>{/each}
							</select>
						</label>
					</div>
				{/if}

				<div class="actions">
					<button type="submit" class="primary" disabled={kinds.length === 0}>
						{status === 'on' ? 'Save changes' : 'Turn on notifications'}
					</button>
					{#if status === 'on'}
						<button type="button" onclick={turnOff}>Turn off</button>
					{/if}
				</div>
			</fieldset>
		</form>
		<p class="hint">Only your browser's push address and these choices are stored.</p>
	{/if}

	<p class="hint" role="status">{message}</p>
</section>

<style>
	.notify {
		max-width: 28rem;
		line-height: 1.4;
	}
	h2 {
		font-size: 1.1rem;
		margin: 0 0 0.75rem;
	}
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
	}
	legend {
		padding: 0;
	}
	.row {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		min-height: 44px;
		border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
		padding: 0.35rem 0;
	}
	.row input {
		width: 1.25rem;
		height: 1.25rem;
		flex: none;
		accent-color: var(--accent, #2f7cf6);
	}
	small {
		display: block;
		opacity: 0.7;
		font-size: 0.8rem;
	}
	.hours,
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 0.75rem;
	}
	select,
	button {
		font: inherit;
		color: inherit;
		background: color-mix(in srgb, currentColor 10%, transparent);
		border: 0;
		border-radius: 0.6rem;
		min-height: 44px;
		padding: 0 0.9rem;
	}
	button {
		cursor: pointer;
		font-weight: 600;
	}
	button.primary {
		background: var(--accent, #1f66d1);
		color: #fff;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.hint {
		font-size: 0.8rem;
		opacity: 0.75;
	}
</style>
