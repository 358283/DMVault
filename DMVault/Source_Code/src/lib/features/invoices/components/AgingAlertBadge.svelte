<script lang="ts">
	import { IconAlertTriangle } from '@tabler/icons-svelte';
	import { cn } from '$lib/shadcn/utils.js';

	interface Props {
		/** Whole days past the due date (0 = no alert rendered). */
		days: number;
		class?: string;
	}

	let { days, class: className }: Props = $props();
</script>

{#if days > 0}
	<span
		class={cn(
			'inline-flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-red-600 dark:text-red-400',
			className
		)}
		title="{days} day{days === 1 ? '' : 's'} past the due date"
	>
		<IconAlertTriangle class="size-3.5" />
		{days} Day{days === 1 ? '' : 's'} Overdue
	</span>
{/if}
