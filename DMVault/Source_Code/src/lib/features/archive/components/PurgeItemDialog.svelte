<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconAlertTriangle, IconLoader2, IconTrash } from '@tabler/icons-svelte';
	import { computePurgeScope, describePurgeScope } from '../helpers';
	import { ARCHIVE_KIND_LABELS, type ArchivedItem } from '../types';

	interface Props {
		item: ArchivedItem | null;
		allItems: ArchivedItem[];
		submitting: boolean;
		onSubmittingChange: (submitting: boolean) => void;
		onPurged: (name: string) => void;
		onCancel: () => void;
	}

	let { item, allItems, submitting, onSubmittingChange, onPurged, onCancel }: Props = $props();

	let confirmation = $state('');

	$effect(() => {
		// Reset the typed confirmation whenever a different item is targeted.
		void item?.key;
		confirmation = '';
	});

	const scope = $derived(item ? computePurgeScope(item, allItems) : null);
	const scopeText = $derived(item && scope ? describePurgeScope(item, scope) : '');
	const confirmed = $derived(confirmation === 'DELETE');

	function handleOpenChange(open: boolean): void {
		if (!open) onCancel();
	}
</script>

<Dialog.Root open={item !== null} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		{#if item && scope}
			<Dialog.Header>
				<Dialog.Title class="flex items-center gap-2 text-destructive">
					<IconTrash class="size-4" />
					Permanently Delete {ARCHIVE_KIND_LABELS[item.kind]}
				</Dialog.Title>
				<Dialog.Description>
					This action is <strong>irreversible</strong>. The record and all associated data will be
					wiped immediately. It will not wait for the 30-day retention window.
				</Dialog.Description>
			</Dialog.Header>

			<div
				class="mt-2 flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4"
			>
				<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-destructive" />
				<div class="min-w-0 text-sm">
					<p class="font-medium text-destructive">{item.name}</p>
					<p class="mt-1 text-destructive/80">
						This permanently deletes {scopeText}.
					</p>
					{#if scope.applications.length > 0 || scope.files.length > 0}
						<ul class="mt-2 max-h-28 space-y-0.5 overflow-y-auto text-xs text-destructive/70">
							{#each scope.applications as app (app.id)}
								<li class="truncate">· Application: {app.name}</li>
							{/each}
							{#each scope.files as file (file.id)}
								<li class="truncate">· File: {file.name}</li>
							{/each}
						</ul>
					{/if}
				</div>
			</div>

			<form
				method="POST"
				action="?/deletePermanently"
				use:enhance={() => {
					onSubmittingChange(true);
					return async ({ result, update }) => {
						onSubmittingChange(false);
						if (result.type === 'success') {
							const name =
								(result.data as { purgedName?: string } | undefined)?.purgedName ?? item?.name;
							await invalidate('db:archived-items');
							await update();
							onPurged(name ?? 'item');
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { purgeError?: string } | undefined)?.purgeError ??
									'Failed to permanently delete item.'
							);
						} else {
							toast.error('An unexpected error occurred.');
						}
					};
				}}
			>
				<input type="hidden" name="kind" value={item.kind} />
				<input type="hidden" name="id" value={item.id} />

				<div class="mt-4 space-y-2">
					<Label for="purge-confirmation" class="text-sm">
						Type <span class="font-mono font-semibold text-destructive">DELETE</span> to confirm
					</Label>
					<Input
						id="purge-confirmation"
						name="confirmation"
						bind:value={confirmation}
						placeholder="DELETE"
						autocomplete="off"
						disabled={submitting}
						class="font-mono"
					/>
				</div>

				<Dialog.Footer class="mt-4">
					<Button type="button" variant="outline" onclick={onCancel} disabled={submitting}>
						Cancel
					</Button>
					<Button type="submit" variant="destructive" disabled={!confirmed || submitting}>
						{#if submitting}
							<IconLoader2 class="size-4 animate-spin" />
							Deleting…
						{:else}
							<IconTrash class="size-4" />
							Delete Permanently
						{/if}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
