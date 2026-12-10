<script lang="ts">
	import { onMount } from 'svelte';
	import { spring } from 'svelte/motion';

	let canvasEl: HTMLCanvasElement | null = $state(null);
	let animationFrameId: number;

	// Svelte Motion Spring physics for smooth liquid wave inertia!
	const mouseSpring = spring(
		{ x: 0, y: 0 },
		{
			stiffness: 0.05,
			damping: 0.35
		}
	);

	function handleMouseMove(e: MouseEvent) {
		if (!canvasEl) return;
		const rect = canvasEl.getBoundingClientRect();
		mouseSpring.set({
			x: e.clientX - rect.left,
			y: e.clientY - rect.top
		});
	}

	onMount(() => {
		if (!canvasEl) return;
		const ctx = canvasEl.getContext('2d');
		if (!ctx) return;

		let width = (canvasEl.width = canvasEl.offsetWidth);
		let height = (canvasEl.height = canvasEl.offsetHeight);

		function handleResize() {
			if (!canvasEl) return;
			width = canvasEl.width = canvasEl.offsetWidth;
			height = canvasEl.height = canvasEl.offsetHeight;
		}

		window.addEventListener('resize', handleResize);

		let time = 0;

		function render() {
			if (!ctx) return;
			time += 0.015;

			// Read current spring physics values
			const currentMouse = $mouseSpring;
			const mouseX = currentMouse.x;
			const mouseY = currentMouse.y;

			ctx.clearRect(0, 0, width, height);

			const numWaves = 6;
			const normMouseX = (mouseX / width - 0.5) * 2; // -1 to 1
			const normMouseY = (mouseY / height - 0.5) * 2; // -1 to 1

			for (let w = 0; w < numWaves; w++) {
				ctx.beginPath();

				const opacity = 0.12 + (w / numWaves) * 0.25;
				const baseHeight = height * 0.3 + (w / numWaves) * height * 0.45;
				const waveFrequency = 0.002 + w * 0.0008;
				const waveSpeed = time * (0.8 + w * 0.2);
				const flexAmplitude = 30 + w * 12 + normMouseY * 25;

				// Gradient stroke
				const grad = ctx.createLinearGradient(0, 0, width, 0);
				grad.addColorStop(0, 'rgba(65, 105, 225, 0)');
				grad.addColorStop(0.3, `rgba(65, 105, 225, ${opacity})`);
				grad.addColorStop(0.7, `rgba(0, 210, 255, ${opacity * 1.2})`);
				grad.addColorStop(1, 'rgba(65, 105, 225, 0)');

				ctx.strokeStyle = grad;
				ctx.lineWidth = 1.8 + w * 0.4;

				let isDrawn = false;

				for (let x = 0; x <= width; x += 15) {
					// Sine wave calculation + mouse spring distortion
					const distToMouse = Math.abs(x - mouseX);
					const mouseFactor = Math.max(0, 1 - distToMouse / 380);

					const sineVal = Math.sin(x * waveFrequency + waveSpeed + normMouseX);
					const mouseEffect = Math.sin(x * 0.01 - time * 2) * mouseFactor * 45;

					const y = baseHeight + sineVal * flexAmplitude + mouseEffect;

					if (!isDrawn) {
						ctx.moveTo(x, y);
						isDrawn = true;
					} else {
						ctx.lineTo(x, y);
					}
				}

				ctx.stroke();
			}

			animationFrameId = requestAnimationFrame(render);
		}

		window.addEventListener('mousemove', handleMouseMove);
		render();

		return () => {
			window.removeEventListener('resize', handleResize);
			window.removeEventListener('mousemove', handleMouseMove);
			if (animationFrameId) cancelAnimationFrame(animationFrameId);
		};
	});
</script>

<div class="pointer-events-none absolute inset-0 z-0 overflow-hidden opacity-80">
	<canvas bind:this={canvasEl} class="h-full w-full"></canvas>
</div>
