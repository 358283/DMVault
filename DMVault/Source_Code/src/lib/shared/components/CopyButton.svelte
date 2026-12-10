<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/shadcn/components/ui/button';
	import * as Tooltip from '$lib/shadcn/components/ui/tooltip';
	import { IconCheck, IconCopy } from '@tabler/icons-svelte';

	interface Props {
		/** Text placed on the clipboard. */
		value: string;
		/** What is being copied - drives the aria-label and the toast ("{label} copied to clipboard."). */
		label?: string;
		/** Extra classes on the ghost icon button. */
		class?: string;
	}

	let { value, label = 'Value', class: className = '' }: Props = $props();

	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;

	async function copy(): Promise<void> {
		try {
			await navigator.clipboard.writeText(value);
			copied = true;
			toast.success(`${label} copied to clipboard.`);
			clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => (copied = false), 2000);
		} catch {
			toast.error(`Failed to copy ${label.toLowerCase()}.`);
		}
	}
</script>

<Tooltip.Root>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				type="button"
				variant="ghost"
				size="icon"
				class="size-6 shrink-0 text-muted-foreground hover:text-foreground {className}"
				aria-label="Copy {label.toLowerCase()}"
				onclick={copy}
			>
				{#if copied}
					<IconCheck class="size-3.5 text-emerald-600 dark:text-emerald-400" />
				{:else}
					<IconCopy class="size-3.5" />
				{/if}
			</Button>
		{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Content side="top">
		<p class="text-xs">{copied ? 'Copied!' : `Copy ${label.toLowerCase()}`}</p>
	</Tooltip.Content>
</Tooltip.Root>
