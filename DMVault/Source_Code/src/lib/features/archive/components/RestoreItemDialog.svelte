<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { IconAlertTriangle, IconLoader2, IconRestore, IconStack2 } from '@tabler/icons-svelte';
	import { buildRestorePayload } from '../helpers';
	import { ARCHIVE_KIND_LABELS, type ArchivedItem, type RestoreOutcome } from '../types';
	import ArchiveTypeBadge from './ArchiveTypeBadge.svelte';
	import { invalidate } from '$app/navigation';

	interface Props {
		item: ArchivedItem | null;
		submitting: boolean;
		onSubmittingChange: (submitting: boolean) => void;
		onRestored: (outcomes: RestoreOutcome[]) => void;
		onCancel: () => void;
	}

	let { item, submitting, onSubmittingChange, onRestored, onCancel }: Props = $props();

	// Local cascade opt-in, reset whenever the target changes.
	let includeChildren = $state(true);

	$effect(() => {
		// Reset the cascade opt-in whenever a different item is targeted.
		void item?.key;
		includeChildren = true;
	});

	const hasArchivedParent = $derived(item?.parent?.isArchived ?? false);
	const childCount = $derived(item?.linkedChildren.length ?? 0);
	const childKindLabel = $derived(item?.kind === 'client' ? 'application' : 'file');

	const totalCount = $derived(1 + (hasArchivedParent ? 1 : 0) + (includeChildren ? childCount : 0));

	function handleOpenChange(open: boolean): void {
		if (!open) onCancel();
	}
</script>

<Dialog.Root open={item !== null} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		{#if item}
			<Dialog.Header>
				<Dialog.Title class="flex items-center gap-2">
					<IconRestore class="size-4" />
					Restore {ARCHIVE_KIND_LABELS[item.kind]}
				</Dialog.Title>
				<Dialog.Description>
					This will restore the {ARCHIVE_KIND_LABELS[item.kind].toLowerCase()} and make it active in the
					system again.
				</Dialog.Description>
			</Dialog.Header>

			<div
				class="mt-2 flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4"
			>
				<IconRestore class="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
				<div class="min-w-0">
					<p class="truncate text-sm font-medium text-emerald-800 dark:text-emerald-200">
						{item.name}
					</p>
					<div class="mt-1"><ArchiveTypeBadge kind={item.kind} /></div>
				</div>
			</div>

			{#if hasArchivedParent && item.parent}
				<div
					class="mt-3 flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4"
				>
					<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
					<p class="text-sm text-amber-800 dark:text-amber-200">
						Its parent {ARCHIVE_KIND_LABELS[item.parent.kind].toLowerCase()}
						<strong>{item.parent.name}</strong> is also archived and
						<strong>will be restored too</strong>. A {ARCHIVE_KIND_LABELS[item.kind].toLowerCase()} can't
						be active under an archived parent.
					</p>
				</div>
			{/if}

			{#if childCount > 0}
				<label
					class="mt-3 flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors hover:bg-muted/50"
				>
					<input
						type="checkbox"
						bind:checked={includeChildren}
						class="mt-0.5 size-4 accent-primary"
					/>
					<span class="flex items-start gap-2 text-sm">
						<IconStack2 class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
						<span>
							Also restore <strong>{childCount}</strong> linked archived {childKindLabel}{childCount ===
							1
								? ''
								: 's'}
							in 1 click
							{#if item.kind === 'application'}
								<span class="block text-xs text-muted-foreground">
									These files come back automatically when the application is restored.
								</span>
							{/if}
						</span>
					</span>
				</label>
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
									'Failed to restore item.'
							);
						} else {
							toast.error('An unexpected error occurred.');
						}
					};
				}}
			>
				<input
					type="hidden"
					name="items"
					value={JSON.stringify(
						buildRestorePayload(item, {
							includeParent: hasArchivedParent,
							includeChildren
						})
					)}
				/>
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
							Restore {totalCount > 1 ? `${totalCount} items` : ARCHIVE_KIND_LABELS[item.kind]}
						{/if}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
