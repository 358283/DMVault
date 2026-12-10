<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconPencil } from '@tabler/icons-svelte';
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

	let fileName = $state('');
	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);

	$effect(() => {
		if (open && file) fileName = file.file_name;
	});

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
			action="?/updateFileMetadata"
			use:enhance={() => {
				submitting = true;
				errorMessage = null;
				return async ({ result }) => {
					submitting = false;
					if (result.type === 'success') {
						toast.success('File renamed.');
						handleOpenChange(false);
						await invalidate(invalidateKey);
					} else if (result.type === 'failure') {
						errorMessage =
							(result.data?.fileError as string | undefined) ?? 'Failed to rename the file.';
					} else {
						errorMessage = 'An unexpected error occurred.';
					}
				};
			}}
		>
			<input type="hidden" name="file_id" value={file?.file_id ?? ''} />

			<Dialog.Header>
				<Dialog.Title class="flex items-center gap-2">
					<IconPencil class="size-5" />
					Rename File
				</Dialog.Title>
				<Dialog.Description>
					Only the display name changes - the encrypted content and its hash chain are untouched.
				</Dialog.Description>
			</Dialog.Header>

			<div class="mt-2 space-y-2">
				<Label for="file-name">File name</Label>
				<Input
					id="file-name"
					name="file_name"
					bind:value={fileName}
					disabled={submitting}
					required
					maxlength={255}
				/>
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
				<Button type="submit" disabled={submitting || !fileName.trim()}>
					{#if submitting}
						<Spinner data-icon="inline-start" /> Saving…
					{:else}
						Save Name
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
