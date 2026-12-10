<script lang="ts">
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { fade } from 'svelte/transition';

	interface Props {
		/** Controls visibility; pair with `$app/state` navigating for route transitions. */
		open: boolean;
		label?: string;
	}

	let { open, label = 'Loading…' }: Props = $props();
</script>

{#if open}
	<div
		class="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-background/80 backdrop-blur-sm"
		role="status"
		aria-live="polite"
		transition:fade={{ duration: 150 }}
	>
		<Spinner class="size-8 text-primary" />
		<p class="text-sm text-muted-foreground">{label}</p>
	</div>
{/if}
