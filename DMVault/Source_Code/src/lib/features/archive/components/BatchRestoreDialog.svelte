<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconLink, IconLoader2, IconRestore } from '@tabler/icons-svelte';
	import { buildBatchRestorePayload } from '../helpers';
	import {
		ARCHIVE_KIND_LABELS,
		type ArchivedItem,
		type ArchiveKind,
		type RestoreOutcome
	} from '../types';

	interface Props {
		open: boolean;
		items: ArchivedItem[];
		allItems: ArchivedItem[];
		submitting: boolean;
		onSubmittingChange: (submitting: boolean) => void;
		onRestored: (outcomes: RestoreOutcome[]) => void;
		onCancel: () => void;
	}

	let {
		open = $bindable(false),
		items,
		allItems,
		submitting,
		onSubmittingChange,
		onRestored,
		onCancel
	}: Props = $props();

	const breakdown = $derived.by(() => {
		const counts: Record<ArchiveKind, number> = { client: 0, application: 0, file: 0 };
		for (const item of items) counts[item.kind]++;
		return (['client', 'application', 'file'] as const)
			.filter((k) => counts[k] > 0)
			.map(
				(k) => `${counts[k]} ${ARCHIVE_KIND_LABELS[k].toLowerCase()}${counts[k] === 1 ? '' : 's'}`
			)
			.join(' · ');
	});

	const batch = $derived(buildBatchRestorePayload(items, allItems));

	function handleOpenChange(isOpen: boolean): void {
		if (!isOpen) onCancel();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconRestore class="size-4" />
				Restore {items.length}
				{items.length === 1 ? 'item' : 'items'}?
			</Dialog.Title>
			<Dialog.Description>{breakdown}</Dialog.Description>
		</Dialog.Header>

		{#if batch.autoIncludedParents.length > 0}
			<div class="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
				<p class="flex items-center gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-200">
					<IconLink class="size-4" />
					Required parents included automatically
				</p>
				<ul class="mt-2 space-y-1 text-sm text-amber-800/90 dark:text-amber-200/80">
					{#each batch.autoIncludedParents as parent (parent.kind + parent.name)}
						<li class="truncate">
							· {ARCHIVE_KIND_LABELS[parent.kind]}: <strong>{parent.name}</strong>
						</li>
					{/each}
				</ul>
				<p class="mt-2 text-xs text-amber-700/80 dark:text-amber-300/70">
					Selected items can't be active while their parent is still archived.
				</p>
			</div>
		{/if}

		<form
			method="POST"
			action="?/restoreItems"
			use:enhance={() => {
				onSubmittingChange(true);
				return async ({ result, update }) => {
					onSubmittingChange(false);
					if (result.type === 'success') {
						const outcomes =
							(result.data as { restoreOutcomes?: RestoreOutcome[] } | undefined)
								?.restoreOutcomes ?? [];
						await invalidate('db:archived-items');
						await update();
						onRestored(outcomes);
					} else if (result.type === 'failure') {
						toast.error(
							(result.data as { restoreError?: string } | undefined)?.restoreError ??
								'Failed to restore items.'
						);
					} else {
						toast.error('An unexpected error occurred.');
					}
				};
			}}
		>
			<input type="hidden" name="items" value={JSON.stringify(batch.payload)} />
			<Dialog.Footer class="mt-4">
				<Button type="button" variant="outline" onclick={onCancel} disabled={submitting}>
					Cancel
				</Button>
				<Button type="submit" disabled={submitting} class="gap-1.5">
					{#if submitting}
						<IconLoader2 class="size-4 animate-spin" />
						Restoring…
					{:else}
						<IconRestore class="size-4" />
						Restore {batch.payload.length}
						{batch.payload.length === 1 ? 'item' : 'items'}
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
