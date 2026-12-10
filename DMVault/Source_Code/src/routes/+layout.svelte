<script lang="ts">
	import './layout.css';
	import { ModeWatcher } from 'mode-watcher';
	import { Toaster } from '$lib/shadcn/components/ui/sonner';
	import { injectAnalytics } from '@vercel/analytics/sveltekit';
	import { injectSpeedInsights } from '@vercel/speed-insights/sveltekit';
	import dmvLogo from '$lib/assets/dmv-logo-light.svg';

	// Vercel Web Analytics + Speed Insights — app-wide, powers /system/health.
	injectAnalytics();
	injectSpeedInsights();

	let { children } = $props();
</script>

<svelte:head><link rel="icon" href={dmvLogo} /></svelte:head>

<ModeWatcher disableHeadScriptInjection />
<Toaster richColors closeButton />

{@render children()}
