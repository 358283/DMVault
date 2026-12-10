<script lang="ts">
	import { onMount } from 'svelte';

	let canvasEl: HTMLCanvasElement | null = $state(null);
	let animationFrameId: number;

	onMount(() => {
		if (!canvasEl) return;
		const ctx = canvasEl.getContext('2d');
		if (!ctx) return;

		let width = (canvasEl.width = window.innerWidth);
		let height = (canvasEl.height = window.innerHeight);

		function handleResize() {
			if (!canvasEl) return;
			width = canvasEl.width = window.innerWidth;
			height = canvasEl.height = window.innerHeight;
		}

		window.addEventListener('resize', handleResize);

		// Cursor position (raw). The rendered spotlight eases toward this each frame,
		// so the response feels soft instead of snappy.
		let targetMouseX = -10000;
		let targetMouseY = -10000;
		let mouseX = -10000;
		let mouseY = -10000;

		function handleMouseMove(e: MouseEvent) {
			targetMouseX = e.clientX;
			targetMouseY = e.clientY;
		}

		function handleMouseLeave() {
			targetMouseX = -10000;
			targetMouseY = -10000;
		}

		window.addEventListener('mousemove', handleMouseMove);
		document.documentElement.addEventListener('mouseleave', handleMouseLeave);

		// Density ramp: index 0 is the dimmest character, last is the brightest
		const ASCII_RAMP = [
			'0',
			'0',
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
			'F'
		];

		const cellWidth = 14;
		const cellHeight = 18;

		// Deterministic hash -> [0, 1) so each cell has a stable random value per frame
		function hashCell(r: number, c: number): number {
			const s = Math.sin(r * 127.1 + c * 311.7) * 43758.5453;
			return s - Math.floor(s);
		}

		// Slow drifting blobs: layered incommensurate sinusoids make the paths
		// feel organic and never visibly repeat. Frequencies are kept tiny so the
		// motion is a gentle wander rather than a sweep.
		const blobs = [
			{ fx1: 0.055, fy1: 0.042, fx2: 0.031, fy2: 0.023, p1: 0.0, p2: 1.7, radius: 0.36, amp: 0.62 },
			{ fx1: 0.038, fy1: 0.061, fx2: 0.021, fy2: 0.029, p1: 2.4, p2: 4.1, radius: 0.27, amp: 0.4 },
			{ fx1: 0.047, fy1: 0.033, fx2: 0.026, fy2: 0.019, p1: 4.9, p2: 0.6, radius: 0.2, amp: 0.28 }
		];

		let time = 0;

		function render() {
			if (!ctx) return;
			time += 0.05;

			// Ease the spotlight toward the cursor for a gentle, lagging feel
			mouseX += (targetMouseX - mouseX) * 0.08;
			mouseY += (targetMouseY - mouseY) * 0.08;

			ctx.clearRect(0, 0, width, height);
			ctx.font = '12px monospace';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';

			const cols = Math.ceil(width / cellWidth);
			const rows = Math.ceil(height / cellHeight);

			// Resolve blob centers for this frame (positions are fractions of viewport)
			const centers = blobs.map((b) => ({
				x:
					(0.5 + 0.34 * Math.sin(time * b.fx1 + b.p1) + 0.14 * Math.sin(time * b.fx2 + b.p2)) *
					width,
				y:
					(0.5 + 0.3 * Math.sin(time * b.fy1 + b.p2) + 0.12 * Math.cos(time * b.fy2 + b.p1)) *
					height,
				radius: b.radius * Math.min(width, height),
				amp: b.amp
			}));

			const isDark = document.documentElement.classList.contains('dark');

			for (let r = 0; r < rows; r++) {
				const y = r * cellHeight + cellHeight / 2;
				for (let c = 0; c < cols; c++) {
					const x = c * cellWidth + cellWidth / 2;
					const h = hashCell(r, c);

					// Soft blob field: sum of gaussian falloffs from each drifting center
					let field = 0;
					for (const ctr of centers) {
						const d = Math.hypot(x - ctr.x, y - ctr.y) / ctr.radius;
						field += ctr.amp * Math.exp(-d * d);
					}

					// Fine per-cell noise so blob edges look organic instead of geometric
					const noise = h * 0.3 - 0.12;
					let intensity = Math.min(1, Math.max(0, field + noise));

					// Subtle cursor spotlight: gently lifts nearby characters.
					// Kept monochrome and low-alpha so it reads as a soft brightening,
					// not a glow. The page background itself does not change.
					const distToMouse = Math.hypot(x - mouseX, y - mouseY);
					const mouseBoost = Math.max(0, 1 - distToMouse / 200) * 0.32;
					intensity = Math.min(1, intensity + mouseBoost);

					let char = '0';
					let alpha = isDark ? 0.07 : 0.08;

					if (intensity > 0.04) {
						const charIdx = Math.floor(intensity * (ASCII_RAMP.length - 1));
						char = ASCII_RAMP[charIdx] ?? '0';

						if (intensity > 0.6) {
							// Blob cores: muted slate with rare desaturated warm/cool tints
							alpha = isDark ? 0.16 + intensity * 0.16 : 0.2 + intensity * 0.16;
							if ((r * 7 + c * 13) % 29 === 0) {
								ctx.fillStyle = isDark ? '#b8995a' : '#92400e'; // desaturated amber
							} else if ((r * 5 + c * 11) % 23 === 0) {
								ctx.fillStyle = isDark ? '#5f87a8' : '#0e7490'; // desaturated cyan
							} else {
								ctx.fillStyle = isDark ? '#94a3b8' : '#1e293b';
							}
						} else if (intensity > 0.25) {
							alpha = isDark ? 0.1 + intensity * 0.12 : 0.13 + intensity * 0.13;
							ctx.fillStyle = isDark ? '#64748b' : '#334155';
						} else {
							alpha = isDark ? 0.07 + intensity * 0.06 : 0.09 + intensity * 0.08;
							ctx.fillStyle = isDark ? '#475569' : '#475569';
						}
					} else {
						ctx.fillStyle = isDark ? '#3f4a5c' : '#64748b';
					}

					ctx.globalAlpha = alpha;
					ctx.fillText(char, x, y);
				}
			}

			ctx.globalAlpha = 1.0;
			animationFrameId = requestAnimationFrame(render);
		}

		render();

		return () => {
			window.removeEventListener('resize', handleResize);
			window.removeEventListener('mousemove', handleMouseMove);
			document.documentElement.removeEventListener('mouseleave', handleMouseLeave);
			if (animationFrameId) cancelAnimationFrame(animationFrameId);
		};
	});
</script>

<div class="pointer-events-none fixed inset-0 z-[1] overflow-hidden">
	<canvas bind:this={canvasEl} class="h-full w-full"></canvas>
</div>
