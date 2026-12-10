<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconRestore, IconX } from '@tabler/icons-svelte';
	import { slide } from 'svelte/transition';

	interface Props {
		count: number;
		onRestoreAll: () => void;
		onClear: () => void;
	}

	let { count, onRestoreAll, onClear }: Props = $props();
</script>

{#if count > 0}
	<div
		class="fixed inset-x-0 bottom-6 z-40 flex justify-center px-4"
		transition:slide={{ duration: 200 }}
	>
		<div
			class="flex items-center gap-3 rounded-full border bg-background/95 px-4 py-2.5 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/80"
		>
			<span class="text-sm font-medium">
				{count} selected
			</span>
			<div class="h-4 w-px bg-border"></div>
			<Button size="sm" class="gap-1.5 rounded-full" onclick={onRestoreAll}>
				<IconRestore class="size-4" />
				Restore Selected ({count})
			</Button>
			<Button
				size="sm"
				variant="ghost"
				class="gap-1.5 rounded-full text-muted-foreground"
				onclick={onClear}
			>
				<IconX class="size-4" />
				Clear
			</Button>
		</div>
	</div>
{/if}
