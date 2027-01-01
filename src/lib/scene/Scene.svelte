<!--
  The living sky: sky, weather, world and Poppy.

  The server (and the share card, and anyone who prefers less motion) gets one
  still frame. In the browser a requestAnimationFrame loop then drives her rig,
  writing transforms straight to the SVG; it stops while the scene is off screen
  or the tab is hidden.
-->
<script lang="ts">
	import { flushSync, onMount, untrack } from 'svelte';
	import type { SceneState } from '../types';
	import { newState, reaction, tick, type Frame, type Step } from './brain';
	import Dog from './Dog.svelte';
	import { drift, frac } from './motion';
	import { toneFor } from './palette';
	import type { Face } from './PoppyHead.svelte';
	import { POSES, solve, type PoseName } from './rig';
	import Setting from './Setting.svelte';
	import { turned, turnedHead } from './turn';
	import { SPOTS, STILL, VIEW, depthScale } from './world';

	let {
		scene,
		moment,
		framed = false,
		paused = false
	}: {
		scene: SceneState;
		moment?: { kind: 'strike' | 'rain' | 'gust'; at: number };
		/**
		 * Draw only what fits the viewBox. Required when rasterizing: resvg aborts on a faded
		 * or clipped group lying wholly off the right or bottom of the canvas.
		 */
		framed?: boolean;
		/** hold her where she is, say while the readings are stale */
		paused?: boolean;
	} = $props();

	const uid = $props.id();
	const indoors = $derived(scene.setting === 'window');
	// She keeps most of her own colour, so she stays the brightest thing in the frame.
	const dogTone = $derived(toneFor(scene.dayPart, scene.condition, indoors ? 0.15 : 0.3));
	const dir = $derived(drift(scene.windDir));
	const gusty = $derived(!indoors && scene.windSpeed >= 6);

	/** How she looks before anything moves. */
	const STILL_LOOK: Record<SceneState['pose'], { pose: PoseName; view: 'side' | 'front'; face: Face; lookBack: boolean }> = {
		'grass-flop': { pose: 'lie', view: 'front', face: 'grin', lookBack: false },
		trail: { pose: 'stand', view: 'side', face: 'calm', lookBack: true },
		'tiny-chair': { pose: 'lie', view: 'front', face: 'calm', lookBack: false },
		asleep: { pose: 'curl', view: 'side', face: 'sleep', lookBack: false }
	};
	const still = $derived(STILL_LOOK[scene.pose]);
	const spot = $derived(STILL[scene.pose]);
	const stillPose = $derived(solve(POSES[still.pose], still.lookBack));
	const stillScale = $derived(depthScale(spot.y));
	const inChair = $derived(scene.pose === 'tiny-chair');
	const inBed = $derived(scene.pose === 'asleep');

	// Discrete parts of her look; these re-render, everything else is written directly.
	let live = $state<{ view: 'side' | 'front'; face: Face; lookBack: boolean } | null>(null);
	const look = $derived(live ?? still);
	let running = $state(true);
	let resync = () => {};
	$effect(() => {
		void [paused, scene.setting, scene.mood];
		untrack(() => resync());
	});

	/** Things she can walk behind, and the line on the floor where each one stands. */
	const furniture = $derived([
		...(scene.setting === 'window'
			? [{ name: 'chair', y: SPOTS.chair.y }, { name: 'bed', y: SPOTS.bed.y }, { name: 'basket', y: 428 }]
			: []),
		...(scene.mood === 'hot' ? [{ name: 'pool', y: SPOTS.pool.y }] : [])
	]);
	let svg: SVGSVGElement;

	const leaves = Array.from({ length: 16 }, (_, i) => ({
		x: frac(i, 0.754877666) * 900 - 250,
		y: 250 + frac(i, 0.569840291) * 200,
		r: frac(i, 0.3819) * 360,
		d: (frac(i, 0.2231) * 6).toFixed(2)
	}));

	const activity = {
		nice: 'playing in the meadow',
		breezy: 'chasing leaves on a breezy trail',
		cool: 'exploring the trail',
		hot: 'keeping cool',
		cold: 'trotting to stay warm',
		snow: 'catching snowflakes',
		fog: 'sniffing through the fog',
		rain: 'splashing in puddles',
		storm: 'sheltering indoors from the storm',
		'rainy-night': 'watching the night rain from her tiny chair',
		'poor-air': 'playing indoors away from the bad air',
		alert: 'staying indoors during a weather alert',
		night: 'asleep in her bed'
	};
	const outfitText = {
		none: '',
		sweater: ', wearing a sweater',
		sunglasses: ', wearing sunglasses',
		raincoat: ', wearing a raincoat'
	};
	const label = $derived(
		`Poppy the dog ${activity[scene.mood]}${outfitText[scene.outfit]}. ${scene.condition.replace('-', ' ')}, ${scene.dayPart === 'golden' ? 'golden hour' : scene.dayPart}.`
	);

	onMount(() => {
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
		const part = (name: string) => svg.querySelector<SVGElement>(`[data-part="${name}"]`);
		const set = (el: Element | null, name: string, value: string | number) => el?.setAttribute(name, String(value));
		const bounds = { min: 60, max: 340 };
		let halfWidth = 220;

		const start = () => {
			const s = STILL[scene.pose];
			const first: Step = { kind: 'pose', time: 2.4, ...STILL_LOOK[scene.pose] };
			return newState(s.x, s.y, s.lift, s.facing, STILL_LOOK[scene.pose].pose, [first]);
		};
		let state = untrack(start);
		let mood = untrack(() => scene.mood);
		let setting = untrack(() => scene.setting);
		let seen = untrack(() => moment?.at);
		const toy = { x: 0, y: 440, name: '' as string };
		let fxClock = 0;
		let frameId = 0;
		let previous = 0;
		let onScreen = true;

		let wasTurning = false;
		const SQUARE = { body: 0, head: 0, tail: 0 };

		/** Rotate the drawing towards us: reshape, repaint and restack it. */
		const comeRound = (pose: ReturnType<typeof solve>, body: Frame['body'], yaw: typeof SQUARE) => {
			const dog = part('dog');
			if (!dog) return;
			const far = dogTone('#d9cddc');
			const coat = dogTone('#fffaf3');
			const shape = turned(pose, body, yaw, { from: scene.outfit === 'raincoat' ? -52 : -26, far, coat });
			for (const [name, attrs] of Object.entries(shape.parts))
				for (const el of dog.querySelectorAll(`[data-part="${name}"]`))
					for (const [key, value] of Object.entries(attrs)) set(el, key, value);
			shape.legs.forEach(({ fill, edge }, i) => {
				const leg = part(`leg${i}`);
				for (const el of leg?.querySelectorAll<SVGElement>('[data-fill]') ?? []) set(el, el.dataset.fill!, fill);
				for (const el of leg?.querySelectorAll('[data-edge]') ?? []) set(el, 'opacity', edge.toFixed(2));
				const paw = leg?.querySelector('[data-paw]') ?? null;
				set(paw, 'stroke-opacity', edge.toFixed(2));
				for (const [key, value] of Object.entries(shape.paw.rect)) set(paw, key, value);
				for (const [key, value] of Object.entries(shape.paw.toes)) set(leg?.querySelector('[data-toes]') ?? null, key, value);
			});
			// painting order is depth order
			const layers = shape.order.map(part).filter((el) => el !== null);
			const home = layers[0]?.parentNode;
			if (home && [...home.children].filter((el) => layers.includes(el as SVGElement)).some((el, i) => el !== layers[i]))
				layers.forEach((el) => home.appendChild(el));
		};

		const draw = (frame: Frame, dt: number) => {
			// part-way round, the head has its own idea of which way it is seen
			const turn = frame.yaw ? turnedHead(solve(frame.body), frame.body, frame.yaw, state.facing) : null;
			const next = { view: turn?.view ?? frame.view, face: frame.face, lookBack: frame.lookBack };
			if (!live || live.view !== next.view || live.face !== next.face || live.lookBack !== next.lookBack) {
				live = next;
				flushSync(); // so the re-rendered head is in place before we move it
			}
			const p = solve(frame.body, frame.lookBack);
			const k = depthScale(state.y + frame.arc.y);
			const ground = state.y - state.lift;
			p.legs.forEach((l, i) => {
				set(part(`upper${i}`), 'transform', l.upper);
				set(part(`lower${i}`), 'transform', l.lower);
				set(part(`paw${i}`), 'transform', l.paw);
			});
			for (const name of ['body', 'haunch']) set(part(name), 'transform', p.body);
			set(part('neck'), 'transform', p.neck);
			set(part('tail'), 'transform', p.tail);
			const head = part('head');
			set(head, 'transform', turn ? turn.transform : frame.view === 'front' ? p.headFront : p.head);
			set(head?.querySelector('[data-part="face"]') ?? null, 'transform', `translate(${(turn?.face ?? 0).toFixed(1)} 0)`);
			// after the usual transforms, so the turn has the last word
			if (frame.yaw) comeRound(p, frame.body, frame.yaw);
			else if (wasTurning) comeRound(p, frame.body, SQUARE);
			wasTurning = frame.yaw !== null;
			set(head?.querySelector('.ear-l') ?? null, 'transform', `rotate(${(-frame.ears).toFixed(1)} -36 -34)`);
			set(head?.querySelector('.ear-r') ?? null, 'transform', `rotate(${(frame.view === 'front' ? frame.ears : -frame.ears).toFixed(1)} 36 -34)`);

			const swing = state.lift > 3 ? { x: 0, y: 0 } : frame.arc;
			const x = state.x + swing.x;
			set(part('dog'), 'transform', `translate(${x.toFixed(2)} ${(ground + swing.y - frame.air).toFixed(2)}) scale(${(state.facing * k).toFixed(3)} ${k.toFixed(3)})`);
			const shadow = part('shadow');
			set(shadow, 'transform', `translate(${x.toFixed(2)} ${(state.y + swing.y).toFixed(2)}) scale(${(k * (1 - Math.min(0.5, frame.air / 120))).toFixed(3)})`);
			set(shadow, 'opacity', state.lift > 3 ? 0 : 0.2);

			// The front edges of the furniture only cover her while she is in it.
			const near = (at: { x: number; y: number }) => state.lift > 4 && Math.abs(state.x - at.x) < 40 && Math.abs(state.y - at.y) < 12;
			set(part('chair-front'), 'opacity', near(SPOTS.chair) ? 1 : 0);
			set(part('bed-front'), 'opacity', near(SPOTS.bed) ? 1 : 0);
			set(part('pool-front'), 'opacity', near(SPOTS.pool) ? 1 : 0);

			for (const { name, y } of furniture)
				set(part(`${name}-over`), 'display', state.lift < 4 && state.y < y - 4 ? 'inline' : 'none');

			// Head and nose in world space, for things that hang around them.
			const hx = x + state.facing * k * (turn?.x ?? p.headAt[0]);
			const hy = ground - frame.air + k * p.headAt[1];
			const nose = hx + state.facing * (frame.lookBack ? -30 : 30) * k;

			// Toys lead the way: each one heads for wherever she is about to go.
			const goal = state.queue.find((step) => step.kind !== 'pose') as { x: number; y: number } | undefined;
			if (frame.toy !== (toy.name || null)) {
				toy.name = frame.toy ?? '';
				toy.x = state.x + state.facing * 70;
				toy.y = state.y;
				for (const name of ['ball', 'butterfly', 'leaf', 'flake']) set(part(name), 'opacity', name === toy.name ? 1 : 0);
			}
			if (toy.name) {
				const to = Math.min(bounds.max + 30, Math.max(bounds.min - 30, goal ? goal.x + state.facing * 48 : nose + state.facing * 12));
				const ease = 1 - Math.exp(-dt * 2.6);
				toy.x += (to - toy.x) * ease;
				toy.y += ((goal?.y ?? state.y) - toy.y) * ease;
				const t = state.time;
				if (toy.name === 'ball') set(part('ball'), 'transform', `translate(${toy.x} ${toy.y - 8 - Math.abs(Math.sin(t * 5)) * Math.min(18, Math.abs(to - toy.x) * 0.3)}) rotate(${toy.x * 6})`);
				else if (toy.name === 'butterfly') set(part('butterfly'), 'transform', `translate(${toy.x + Math.sin(t * 2.3) * 16} ${toy.y - 76 + Math.sin(t * 4.1) * 14}) scale(${0.55 + 0.45 * Math.abs(Math.sin(t * 16))} 1)`);
				else if (toy.name === 'leaf') set(part('leaf'), 'transform', `translate(${toy.x} ${toy.y - 22 - Math.abs(Math.sin(t * 3)) * 30}) rotate(${t * 260})`);
				else set(part('flake'), 'transform', `translate(${nose + Math.sin(t * 2) * 10} ${hy - 80 + ((t * 40) % 66)}) rotate(${t * 60})`);
			}

			fxClock = frame.fx ? fxClock + dt : 0;
			for (let i = 0; i < 10; i++) {
				const drop = part(`drop${i}`);
				if (frame.fx === 'splash' || frame.fx === 'shake') {
					const u = (fxClock * 1.8 + i / 10) % 1;
					const side = i % 2 ? 1 : -1;
					const cx = state.x + side * (14 + (i % 5) * 9) * u * 1.8;
					const cy = frame.fx === 'splash'
						? state.y - (60 + (i % 3) * 18) * u * (1 - u) * 2
						: ground - 44 - Math.sin((i * 2.4) % Math.PI) * 50 * u + 60 * u * u;
					set(drop, 'transform', `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`);
					set(drop, 'opacity', (1 - u).toFixed(2));
				} else set(drop, 'opacity', 0);
			}
			for (let i = 0; i < 3; i++) {
				const u = (fxClock * (frame.fx === 'breath' ? 0.9 : 0.4) + i / 3) % 1;
				const puff = part(`puff${i}`);
				set(puff, 'opacity', frame.fx === 'breath' ? (0.75 * (1 - u)).toFixed(2) : 0);
				set(puff, 'transform', `translate(${nose + state.facing * u * 30} ${hy + 8 - u * 10}) scale(${0.4 + u})`);
				const z = part(`zzz${i}`);
				set(z, 'opacity', frame.fx === 'zzz' ? Math.sin(Math.PI * u).toFixed(2) : 0);
				set(z, 'transform', `translate(${hx + 14 + u * 26} ${hy - 26 - u * 52}) scale(${0.5 + u * 0.6})`);
			}
			const dream = part('dream');
			set(dream, 'opacity', frame.fx === 'dream' ? Math.min(1, fxClock * 2).toFixed(2) : 0);
			set(dream, 'transform', `translate(${hx + 30} ${hy - 62 + Math.sin(state.time * 2) * 3})`);
			const bark = part('bark');
			set(bark, 'opacity', frame.fx === 'bark' ? 1 : 0);
			set(bark, 'transform', `translate(${hx} ${hy - 52})`);
		};

		const loop = (now: number) => {
			frameId = requestAnimationFrame(loop);
			const dt = Math.min(0.05, previous ? (now - previous) / 1000 : 0.016);
			previous = now;
			if (scene.setting !== setting) {
				setting = scene.setting;
				mood = scene.mood;
				state = start();
			} else if (scene.mood !== mood) {
				mood = scene.mood;
				state.queue = [];
				state.stepTime = 0;
			}
			if (moment && moment.at !== seen) {
				seen = moment.at;
				state.queue = reaction(moment.kind, scene.setting === 'window');
				state.stepTime = 0;
			}
			const wind = scene.setting === 'window' ? 0 : scene.windSpeed;
			draw(tick(state, dt, mood, bounds, Math.random, wind), dt);
		};

		const sync = () => {
			const go = onScreen && !document.hidden && !calm.matches && !paused;
			running = go || calm.matches;
			// Held still, she must still move house when the scene does.
			if (!go && !calm.matches && scene.setting !== setting) {
				setting = scene.setting;
				mood = scene.mood;
				state = start();
				draw(tick(state, 0.016, mood, bounds, Math.random, 0), 0.016);
			}
			cancelAnimationFrame(frameId);
			previous = 0;
			if (go) frameId = requestAnimationFrame(loop);
		};

		// Keep her inside whatever slice of the world this screen shows.
		const size = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			if (!width || !height) return;
			const scale = Math.min(width / VIEW.width, height / VIEW.height);
			halfWidth = Math.min(520, width / scale / 2);
			const middle = VIEW.x + VIEW.width / 2;
			bounds.min = middle - halfWidth + 96;
			bounds.max = middle + halfWidth - 96;
		});
		size.observe(svg);
		const seeing = new IntersectionObserver(([entry]) => {
			onScreen = entry.isIntersecting;
			sync();
		});
		seeing.observe(svg);
		document.addEventListener('visibilitychange', sync);
		calm.addEventListener('change', sync);
		resync = sync;
		sync();

		return () => {
			resync = () => {};
			cancelAnimationFrame(frameId);
			size.disconnect();
			seeing.disconnect();
			document.removeEventListener('visibilitychange', sync);
			calm.removeEventListener('change', sync);
		};
	});
</script>

{#snippet leaf(x: number, y: number, r: number)}
	<path transform="translate({x} {y}) rotate({r})" d="M-6 0C-2-4.5 4-4 7 0C3 4-2 4-6 0Z" fill="#c9b458" />
{/snippet}

<svg bind:this={svg} class={{ paused: !running }} xmlns="http://www.w3.org/2000/svg" viewBox="{VIEW.x} {VIEW.y} {VIEW.width} {VIEW.height}" width="100%" height="100%" preserveAspectRatio="xMidYMax meet" role="img" aria-label={label}>
	<defs>
		<radialGradient id="{uid}-scrim" cx="40" cy="70" r="300" gradientUnits="userSpaceOnUse">
			<stop offset="0" stop-color="#050a20" stop-opacity="0.2" />
			<stop offset="1" stop-color="#050a20" stop-opacity="0" />
		</radialGradient>
	</defs>

	<Setting {scene} {uid} {framed} />
	<rect x="-720" y="-700" width="1840" height="1120" fill="url(#{uid}-scrim)" />

	<ellipse data-part="shadow" rx="80" ry="12" fill="#10281c" opacity={spot.lift > 3 ? 0 : 0.2} transform="translate({spot.x} {spot.y}) scale({stillScale})" />
	<g data-part="dog" transform="translate({spot.x} {spot.y - spot.lift}) scale({spot.facing * stillScale} {stillScale})">
		<Dog pose={stillPose} outfit={scene.outfit} uid="{uid}-dog" t={dogTone} view={look.view} face={look.face} lookBack={look.lookBack} />
	</g>

	{#if !framed}
		{#each furniture as { name } (name)}
			<use href="#{uid}-{name}" data-part="{name}-over" display="none" />
		{/each}
	{/if}

	{#if indoors}
		<g data-part="chair-front" opacity={inChair ? 1 : 0} transform="translate({SPOTS.chair.x} {SPOTS.chair.y})">
			<g fill={dogTone('#a199c6')}>
				<rect x="-68" y="-28" width="30" height="36" rx="14" />
				<rect x="38" y="-28" width="30" height="36" rx="14" />
			</g>
			<rect x="-44" y="-22" width="88" height="26" rx="10" fill={dogTone('#7d74a3')} />
		</g>
		<path data-part="bed-front" opacity={inBed ? 1 : 0} transform="translate({SPOTS.bed.x} {SPOTS.bed.y})" fill={dogTone('#66bccb')} d="M-76 6C-66-2-60 4-50 8C-20 17 20 17 50 8C60 4 66-2 76 6C70 32-70 32-76 6Z" />
	{:else if scene.mood === 'hot'}
		<g data-part="pool-front" opacity="0" transform="translate({SPOTS.pool.x} {SPOTS.pool.y})">
			<path fill={dogTone('#8fe0f4')} opacity="0.75" d="M-56-6C-20 2 20 2 56-6C52 16-52 16-56-6Z" />
			<path fill={dogTone('#ff8d7a')} d="M-68 2C-50 20 50 20 68 2C66 32-66 32-68 2Z" />
		</g>
	{/if}

	<!-- props the animation brings out; hidden in the still frame -->
	<g pointer-events="none" display={framed && !inBed ? 'none' : undefined}>
		<g data-part="ball" opacity="0"><circle r="8" fill="#ff6f61" /><path d="M-8 0Q0-4 8 0" fill="none" stroke="#ffe27d" stroke-width="2.5" /></g>
		<g data-part="butterfly" opacity="0"><ellipse cx="-6" cy="-3" rx="6" ry="8" fill="#ff9f43" /><ellipse cx="6" cy="-3" rx="6" ry="8" fill="#ff9f43" /><ellipse cx="-4" cy="6" rx="4" ry="5" fill="#ffd23f" /><ellipse cx="4" cy="6" rx="4" ry="5" fill="#ffd23f" /><rect x="-1.2" y="-8" width="2.4" height="17" rx="1.2" fill="#3d3040" /></g>
		<g data-part="leaf" opacity="0"><path d="M-10 0C-4-8 6-7 11 0C5 7-3 7-10 0Z" fill="#e2a045" /></g>
		<g data-part="flake" opacity="0" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"><path d="M-7 0H7M-3.5-6L3.5 6M-3.5 6L3.5-6" /></g>
		{#each Array.from({ length: 10 }, (_, i) => i) as i}
			<circle data-part="drop{i}" r={2 + (i % 3)} fill="#c4eafd" opacity="0" />
		{/each}
		{#each [0, 1, 2] as i}
			<circle data-part="puff{i}" r="7" fill="#ffffff" opacity="0" />
			<g data-part="zzz{i}" opacity={inBed ? 1 : 0} transform="translate({spot.x + 62 + i * 17} {spot.y - 76 - i * 20}) scale({0.7 + i * 0.2})">
				<path d="M-7-7H7L-7 7H7" fill="none" stroke="#fff3c4" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
			</g>
		{/each}
		<g data-part="dream" opacity="0">
			<g fill="#ffffff"><circle cx="-18" cy="26" r="3" /><circle cx="-11" cy="17" r="5" /><ellipse cx="8" cy="-6" rx="30" ry="22" /></g>
			<circle cx="8" cy="-6" r="10" fill="#ff6f61" /><path d="M-2-6Q8-11 18-6" fill="none" stroke="#ffe27d" stroke-width="2.5" />
		</g>
		<g data-part="bark" opacity="0" stroke="#ffe27d" stroke-width="5" stroke-linecap="round"><path d="M0-14V0M0 9v1M-16-10l7 9M16-10l-7 9" /></g>
	</g>

	{#if scene.condition === 'fog' && !indoors}
		<radialGradient id="{uid}-mist">
			<stop offset="0" stop-color="#eef1f3" stop-opacity="1" />
			<stop offset="0.55" stop-color="#eef1f3" stop-opacity="0.7" />
			<stop offset="1" stop-color="#eef1f3" stop-opacity="0" />
		</radialGradient>
		{#each [[-420, 330, 320, 60, 0.7], [90, 300, 300, 52, 0.75], [480, 340, 300, 52, 0.7], [320, 372, 260, 40, 0.45], [20, 440, 320, 50, 0.3], [820, 310, 320, 56, 0.7]] as [cx, cy, rx, ry, o], i}
			{#if !framed || (cx - rx < VIEW.x + VIEW.width && cx + rx > VIEW.x)}
			<g class="fog" style="animation-delay:-{i * 7}s">
				<ellipse {cx} {cy} {rx} {ry} fill="url(#{uid}-mist)" opacity={o} />
			</g>
			{/if}
		{/each}
	{/if}

	{#if scene.condition === 'haze'}
		<rect x="-720" y="-700" width="1840" height="1220" fill="#c9854a" opacity="0.14" />
	{/if}

	{#if gusty}
		<g>
			{#each leaves as l}
				<g class={['leaf', { west: dir < 0 }]} style="animation-delay:-{l.d}s;animation-duration:{Math.max(3, 48 / scene.windSpeed).toFixed(1)}s">
					{@render leaf(l.x, l.y, l.r)}
				</g>
			{/each}
		</g>
	{/if}

	{#if moment}
		{#key moment.at}
			<g pointer-events="none">
				{#if moment.kind === 'strike'}
					<rect class="flash" x="-720" y="-700" width="1840" height="1220" fill="#eef2ff" opacity="0" />
				{:else if moment.kind === 'rain' && !indoors}
					<g fill="#d8eeff">
						{#each Array.from({ length: 22 }, (_, i) => i) as i}
							<g class="drop" style="animation-delay:{(i * 0.07).toFixed(2)}s" opacity="0">
								<path transform="translate({-20 + frac(i, 0.754877666) * 440} {150 + frac(i, 0.569840291) * 290})" d="M0-10C3-4 6 0 6 4a6 6 0 0 1-12 0C-6 0-3-4 0-10Z" />
							</g>
						{/each}
					</g>
				{/if}
			</g>
		{/key}
	{/if}
</svg>

<style>
	svg { display: block; }
	.paused :global(*) { animation-play-state: paused !important; }
	.fog { animation: fog 21s ease-in-out infinite alternate; }
	@keyframes fog { to { transform: translateX(45px); } }
	.leaf { animation: blow linear infinite; }
	.west { animation-direction: reverse !important; }
	@keyframes blow {
		from { transform: translate(-640px, -20px); }
		50% { transform: translate(0, 12px); }
		to { transform: translate(640px, -10px); }
	}
	.flash { animation: flash 0.9s ease-out; }
	@keyframes flash { 5% { opacity: 0.85; } 15% { opacity: 0.1; } 25% { opacity: 0.7; } 100% { opacity: 0; } }
	.drop { animation: drop 0.9s ease-in; }
	@keyframes drop { 0% { opacity: 0.95; transform: translateY(-90px); } 85% { opacity: 0.9; } 100% { opacity: 0; transform: translateY(40px); } }
	@media (prefers-reduced-motion: reduce) {
		* { animation: none !important; }
		.leaf { display: none; }
	}
</style>
