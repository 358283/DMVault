<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconArchive } from '@tabler/icons-svelte';
	import type { ApplicationFile } from '../types';

	interface Props {
		open: boolean;
		files: ApplicationFile[];
		/** Route invalidation key owning the surrounding file list. */
		invalidateKey?: string;
		onClose: () => void;
		/** Runs after a successful batch archive (e.g. clears the selection). */
		onArchived?: () => void;
	}

	let {
		open = $bindable(false),
		files,
		invalidateKey = 'db:application-detail',
		onClose,
		onArchived
	}: Props = $props();

	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);

	const PREVIEW_LIMIT = 5;
	const previewNames = $derived(files.slice(0, PREVIEW_LIMIT).map((f) => f.file_name));
	const overflowCount = $derived(Math.max(0, files.length - PREVIEW_LIMIT));

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) {
			errorMessage = null;
			onClose();
		}
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<form
			method="POST"
			action="?/archiveFiles"
			use:enhance={() => {
				submitting = true;
				errorMessage = null;
				return async ({ result }) => {
					submitting = false;
					if (result.type === 'success') {
						const count = (result.data?.archivedCount as number | undefined) ?? files.length;
						toast.success(
							count === 1 ? 'File archived.' : `${count} files archived.`,
							count < files.length
								? { description: `${files.length - count} could not be archived.` }
								: undefined
						);
						onArchived?.();
						handleOpenChange(false);
						await invalidate(invalidateKey);
					} else if (result.type === 'failure') {
						errorMessage =
							(result.data?.fileError as string | undefined) ?? 'Failed to archive the files.';
					} else {
						errorMessage = 'An unexpected error occurred.';
					}
				};
			}}
		>
			<input
				type="hidden"
				name="file_ids"
				value={JSON.stringify(files.map((file) => file.file_id))}
			/>

			<Dialog.Header>
				<Dialog.Title class="flex items-center gap-2">
					<IconArchive class="size-5" />
					Archive {files.length}
					{files.length === 1 ? 'File' : 'Files'}
				</Dialog.Title>
				<Dialog.Description>
					These files will be hidden from their applications immediately. Encrypted blobs and
					ledgers stay intact - restoring brings them back.
				</Dialog.Description>
			</Dialog.Header>

			<div class="mt-2 rounded-lg border bg-muted/40 p-3">
				<ul class="space-y-1 text-sm">
					{#each previewNames as name (name)}
						<li class="truncate font-medium">{name}</li>
					{/each}
					{#if overflowCount > 0}
						<li class="text-xs text-muted-foreground">…and {overflowCount} more</li>
					{/if}
				</ul>
			</div>

			{#if errorMessage}
				<p class="mt-3 text-sm text-destructive">{errorMessage}</p>
			{/if}

			<Dialog.Footer class="mt-4">
				<Button
					type="button"
					variant="outline"
					onclick={() => handleOpenChange(false)}
					disabled={submitting}
				>
					Cancel
				</Button>
				<Button type="submit" variant="destructive" disabled={submitting || files.length === 0}>
					{#if submitting}
						<Spinner data-icon="inline-start" /> Archiving…
					{:else}
						Archive {files.length === 1 ? 'File' : 'Files'}
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
