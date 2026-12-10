<script lang="ts">
	import LandingNavBar from '$lib/components/landing/LandingNavBar.svelte';
	import AsciiBackground from '$lib/components/landing/AsciiBackground.svelte';

	let { children } = $props();
</script>

<!-- Full-Page Background Container -->
<div
	class="pointer-events-none fixed inset-0 z-0 min-h-screen w-full overflow-hidden bg-background"
>
	<!-- Top Radial Spotlight Glow (Ellipse 80% 80% at 50% -20%) -->
	<div
		class="pointer-events-none absolute inset-0 h-full w-full opacity-80"
		style="background: radial-gradient(ellipse 80% 80% at 50% -20%, color-mix(in srgb, var(--primary) 30%, transparent), transparent);"
	></div>

	<!-- Sweeping ASCII Density Field Background -->
	<AsciiBackground />

	<!-- Background Static Noise Texture Overlay -->
	<div
		class="pointer-events-none absolute inset-0 h-full w-full opacity-10 mix-blend-overlay dark:opacity-15"
		style="background-image: url('/noise.png'); background-repeat: repeat;"
	></div>
</div>

<div class="relative z-10 flex min-h-screen flex-col">
	<LandingNavBar />
	{@render children()}
</div>
