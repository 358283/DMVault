<script lang="ts">
	import { onMount } from 'svelte';

	// Security phrases for click / auto rotation
	const PHRASES = [
		'cryptographically.',
		'sovereignly.',
		'immutably.',
		'privately.',
		'zero-knowledge.'
	];

	const HEX_POOL = [
		'0',
		'1',
		'2',
		'3',
		'4',
		'5',
		'6',
		'7',
		'8',
		'9',
		'A',
		'B',
		'C',
		'D',
		'E',
		'F',
		'x'
	];

	const RADIUS = 85; // Proximity lens radius in pixels
	const AUTO_INITIAL_DELAY = 5_000; // wait after hover ends before the first auto rotation
	const AUTO_INTERVAL = 10_000; // pause between automatic rotations

	let phraseIndex = $state(0);
	let currentPhrase = $state(PHRASES[0]);

	let charEls = $state<(HTMLSpanElement | null)[]>([]);
	let hoverTick = $state(0);

	let activeChars = $state<string[]>(PHRASES[0].split(''));
	let charScales = $state<number[]>(PHRASES[0].split('').map(() => 1));
	let charLifts = $state<number[]>(PHRASES[0].split('').map(() => 0));
	let isHexActive = $state<boolean[]>(PHRASES[0].split('').map(() => false));

	let isHovered = $state(false);
	let isTransitioning = $state(false);
	let autoTimer: ReturnType<typeof setTimeout> | undefined;
	let transitionInterval: ReturnType<typeof setInterval> | undefined;

	function randomHex(): string {
		return HEX_POOL[Math.floor(Math.random() * HEX_POOL.length)];
	}

	// Deterministic Hex mapping for characters near cursor
	function getHexForPosition(index: number, tick: number): string {
		const seed = (index * 13 + tick * 3) % HEX_POOL.length;
		return HEX_POOL[seed];
	}

	function stopAutoTimer() {
		if (autoTimer) {
			clearTimeout(autoTimer);
			autoTimer = undefined;
		}
	}

	function scheduleNextAuto(delay: number = AUTO_INTERVAL) {
		stopAutoTimer();
		if (isHovered) return;
		autoTimer = setTimeout(() => cyclePhrase(), delay);
	}

	function resetVisualState() {
		activeChars = currentPhrase.split('');
		charScales = activeChars.map(() => 1);
		charLifts = activeChars.map(() => 0);
		isHexActive = activeChars.map(() => false);
	}

	// Mouse proximity logic with a spring curve for character magnification
	function handleMouseMove(e: MouseEvent) {
		// Hover must not fight the hex transition animation.
		if (isTransitioning) return;
		hoverTick++;

		const length = activeChars.length;
		const newScales: number[] = Array.from({ length }, () => 1);
		const newLifts: number[] = Array.from({ length }, () => 0);
		const newActive: string[] = activeChars.slice();
		const newIsHex: boolean[] = Array.from({ length }, () => false);

		for (let i = 0; i < length; i++) {
			const el = charEls[i];
			// Guard against stale element references left behind by longer
			// previous phrases - they are detached from the DOM so they must
			// never react to the cursor (this caused hex chars to pop up in
			// "empty space" next to the text).
			if (!el || !el.isConnected) continue;

			const rect = el.getBoundingClientRect();
			const charX = rect.left + rect.width / 2;
			const charY = rect.top + rect.height / 2;
			const dist = Math.hypot(e.clientX - charX, e.clientY - charY);

			if (dist < RADIUS) {
				// Character is near cursor!
				const factor = 1 - dist / RADIUS; // 0 (boundary) to 1 (directly under cursor)
				const springFactor = Math.sin((factor * Math.PI) / 2); // Smooth spring curve

				// 1. Get bigger (up to 1.22x scale)
				newScales[i] = 1 + springFactor * 0.22;
				// 2. Lift up (-5px)
				newLifts[i] = -springFactor * 5;

				// 3. Translate text near cursor into Hex Code!
				const char = activeChars[i];
				if (char === '.' || char === ' ') {
					newActive[i] = char;
					newIsHex[i] = false;
				} else {
					newActive[i] = getHexForPosition(i, hoverTick);
					newIsHex[i] = true;
				}
			}
		}

		activeChars = newActive;
		charScales = newScales;
		charLifts = newLifts;
		isHexActive = newIsHex;
	}

	function handleMouseEnter() {
		isHovered = true;
		stopAutoTimer();
	}

	function handleMouseLeave() {
		isHovered = false;
		scheduleNextAuto(AUTO_INITIAL_DELAY);
		if (isTransitioning) return;
		resetVisualState();
	}

	// Phase 1 of the transition: the whole text scrambles into random hex code.
	function beginScramble(nextPhrase: string) {
		stopAutoTimer();

		let tick = 0;
		transitionInterval = setInterval(() => {
			tick++;
			activeChars = activeChars.map((char) => (char === ' ' ? char : randomHex()));
			charScales = activeChars.map(() => 1 + Math.random() * 0.1);
			charLifts = activeChars.map(() => (Math.random() - 0.5) * 6);
			isHexActive = activeChars.map(() => true);

			if (tick >= 6) {
				if (transitionInterval) clearInterval(transitionInterval);
				transitionInterval = undefined;
				beginDecode(nextPhrase);
			}
		}, 40);
	}

	// Phase 2 of the transition: the hex resolves into the next phrase, left to right.
	function beginDecode(nextPhrase: string) {
		phraseIndex = (phraseIndex + 1) % PHRASES.length;
		currentPhrase = nextPhrase;

		const target = nextPhrase.split('');
		const hexLength = activeChars.length;
		const length = Math.max(hexLength, target.length);

		// Pad with hidden characters so a longer phrase can resolve smoothly.
		if (activeChars.length < length) {
			const pad = length - activeChars.length;
			activeChars = [...activeChars, ...Array.from({ length: pad }, () => '')];
			charScales = [...charScales, ...Array.from({ length: pad }, () => 0)];
			charLifts = [...charLifts, ...Array.from({ length: pad }, () => 0)];
			isHexActive = [...isHexActive, ...Array.from({ length: pad }, () => false)];
		}

		const revealed: (string | null)[] = Array.from({ length }, () => null);
		const appeared: boolean[] = Array.from({ length }, () => false);
		let revealIndex = 0;

		transitionInterval = setInterval(() => {
			// Reveal a couple of characters per tick, left to right.
			for (let i = 0; i < 2 && revealIndex < length; i++, revealIndex++) {
				revealed[revealIndex] = revealIndex < target.length ? target[revealIndex] : 'REMOVE';
			}

			const nextChars: string[] = [];
			const nextScales: number[] = [];
			const nextLifts: number[] = [];
			const nextIsHex: boolean[] = [];

			revealed.forEach((r, i) => {
				if (r === null) {
					// Still locked in hex.
					nextChars.push(i < hexLength ? randomHex() : '');
					nextScales.push(i < hexLength ? 1 + Math.random() * 0.08 : 0);
					nextLifts.push(0);
					nextIsHex.push(true);
				} else if (r === 'REMOVE') {
					// Character that no longer exists in the next phrase: shrink away.
					nextChars.push('');
					nextScales.push(0.2);
					nextLifts.push(0);
					nextIsHex.push(false);
				} else {
					// Character settling into the next phrase - pops in oversized
					// on its reveal tick, then the CSS transition eases it down.
					const justAppeared = !appeared[i];
					appeared[i] = true;
					nextChars.push(r);
					nextScales.push(justAppeared ? 1.35 : 1);
					nextLifts.push(justAppeared ? -3 : 0);
					nextIsHex.push(false);
				}
			});

			activeChars = nextChars;
			charScales = nextScales;
			charLifts = nextLifts;
			isHexActive = nextIsHex;

			if (revealIndex >= length) {
				if (transitionInterval) clearInterval(transitionInterval);
				transitionInterval = undefined;

				// Let the settled characters ease back to normal, then unlock.
				setTimeout(() => {
					resetVisualState();
					isTransitioning = false;
					scheduleNextAuto(AUTO_INTERVAL);
				}, 200);
			}
		}, 42);
	}

	function cyclePhrase() {
		// Prevent clicks (and stale auto triggers) while a transition is running.
		if (isTransitioning) return;

		isTransitioning = true;
		const nextPhrase = PHRASES[(phraseIndex + 1) % PHRASES.length];
		beginScramble(nextPhrase);
	}

	onMount(() => {
		scheduleNextAuto(AUTO_INITIAL_DELAY);
		return () => {
			stopAutoTimer();
			if (transitionInterval) {
				clearInterval(transitionInterval);
				transitionInterval = undefined;
			}
		};
	});
</script>

<div
	class="relative flex min-h-[calc(100vh-4rem)] w-full items-center justify-center overflow-hidden px-4 py-20 text-foreground transition-colors duration-300"
>
	<!-- Content Container -->
	<div class="relative z-10 mx-auto flex max-w-4xl flex-col items-center text-center">
		<!-- Main Heading -->
		<h1
			class="text-4xl leading-tight font-extrabold tracking-tight sm:text-5xl md:text-6xl lg:text-7xl"
		>
			<span class="block text-foreground drop-shadow-xs sm:text-4xl md:text-5xl lg:text-6xl"
				>Securing your digital</span
			>
			<span class="block text-foreground drop-shadow-xs sm:text-4xl md:text-5xl lg:text-6xl"
				>assets,</span
			>

			<!-- Animated Hover Target Text "cryptographically." -->
			<div class="relative mt-2 inline-block">
				<!-- Interactive Word Container -->
				<span
					class="relative inline-flex cursor-pointer items-center justify-center px-3 py-2 font-black text-[var(--primary)] transition-all duration-300 select-none"
					onmouseenter={handleMouseEnter}
					onmousemove={handleMouseMove}
					onmouseleave={handleMouseLeave}
					onclick={cyclePhrase}
					onkeydown={(e) => e.key === 'Enter' && cyclePhrase()}
					role="button"
					tabindex="0"
					aria-label="Animated security description. Click to change."
				>
					<!-- Render individual characters with Hex conversion and spring magnification -->
					{#each activeChars as char, i (i)}
						{@const scale = charScales[i] ?? 1}
						{@const lift = charLifts[i] ?? 0}
						{@const isHex = isHexActive[i] ?? false}
						<span
							bind:this={charEls[i]}
							class="inline-block font-mono"
							class:font-sans={!isHex}
							class:font-mono={isHex}
							class:opacity-0={char === ''}
							class:text-[var(--primary)]={!isHex}
							class:text-[var(--chart-1)]={isHex}
							style="transform: scale({scale}) translateY({lift}px); transform-origin: bottom center; transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1), color 220ms ease, opacity 220ms ease; text-shadow: {scale >
							1.08
								? '0 0 14px color-mix(in srgb, var(--chart-1) 60%, transparent)'
								: 'none'};"
						>
							{char === ' ' ? '\u00A0' : char}
						</span>
					{/each}
				</span>
			</div>
		</h1>

		<!-- Inspect Security Mechanics Button -->
		<a href="/login" class="group mt-24 flex cursor-pointer flex-col items-center gap-2">
			<span
				class="font-mono text-xs tracking-[0.2em] text-muted-foreground/70 uppercase transition-colors duration-300 group-hover:text-[var(--primary)]"
			>
				Click to Login
			</span>
			<span
				class="h-[1px] w-8 bg-muted-foreground/30 transition-all duration-300 group-hover:w-16 group-hover:bg-[var(--primary)]"
			></span>
		</a>
	</div>
</div>
