<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { IconHistory } from '@tabler/icons-svelte';
	import { formatDate, formatRelativeTime, formatTime } from '$lib/utils/formatter';
	import type { TimelineUserMap } from '../types';

	/** Issue 4: compact "Last modified by X · Nh ago" chip + micro-history popover. */
	interface Props {
		lastModifiedBy: string | null | undefined;
		updatedAt: string;
		users: TimelineUserMap;
	}

	let { lastModifiedBy, updatedAt, users }: Props = $props();

	const info = $derived(lastModifiedBy ? users[lastModifiedBy] : undefined);
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<button
				{...props}
				class="inline-flex items-center gap-1 rounded-full border border-transparent px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground"
			>
				<IconHistory class="size-3" />
				{#if info}
					Last modified by {info.short} · {formatRelativeTime(updatedAt)}
				{:else}
					Updated {formatRelativeTime(updatedAt)}
				{/if}
			</button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-72" align="end">
		<div class="flex flex-col gap-1.5">
			<h4 class="text-sm font-semibold">Last modified</h4>
			{#if info}
				<p class="text-sm font-medium">
					{info.full}
					<span class="font-normal text-muted-foreground">({info.role})</span>
				</p>
			{:else}
				<p class="text-sm text-muted-foreground">
					Modifier not recorded. This change predates modification tracking.
				</p>
			{/if}
			<p class="border-t pt-1.5 text-xs text-muted-foreground">
				{formatDate(updatedAt)} at {formatTime(updatedAt)} · {formatRelativeTime(updatedAt)}
			</p>
		</div>
	</Popover.Content>
</Popover.Root>
