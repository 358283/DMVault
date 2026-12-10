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
		file: ApplicationFile | null;
		/** Route invalidation key owning the surrounding file list. */
		invalidateKey?: string;
		onClose: () => void;
	}

	let {
		open = $bindable(false),
		file,
		invalidateKey = 'db:application-detail',
		onClose
	}: Props = $props();

	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);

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
			action="?/archiveFile"
			use:enhance={() => {
				submitting = true;
				errorMessage = null;
				return async ({ result }) => {
					submitting = false;
					if (result.type === 'success') {
						toast.success('File archived', {
							description: `"${file?.file_name}" was moved to the archive.`
						});
						handleOpenChange(false);
						await invalidate(invalidateKey);
					} else if (result.type === 'failure') {
						errorMessage =
							(result.data?.fileError as string | undefined) ?? 'Failed to archive the file.';
					} else {
						errorMessage = 'An unexpected error occurred.';
					}
				};
			}}
		>
			<input type="hidden" name="file_id" value={file?.file_id ?? ''} />

			<Dialog.Header>
				<Dialog.Title class="flex items-center gap-2">
					<IconArchive class="size-5" />
					Archive File
				</Dialog.Title>
				<Dialog.Description>
					This file will be hidden from the application immediately. Its encrypted blob and ledger
					stay intact - restoring the application (or the file) brings it back.
				</Dialog.Description>
			</Dialog.Header>

			<div class="mt-2 rounded-lg border bg-muted/40 p-3">
				<p class="truncate text-sm font-medium">{file?.file_name}</p>
				<p class="mt-0.5 text-xs text-muted-foreground">
					v{file?.current_version} · uploaded by {file?.uploader_name}
				</p>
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
				<Button type="submit" variant="destructive" disabled={submitting}>
					{#if submitting}
						<Spinner data-icon="inline-start" /> Archiving…
					{:else}
						Archive File
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
