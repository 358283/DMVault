<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconAlertTriangle } from '@tabler/icons-svelte';

	/** Confirms abandoning unsaved company-detail edits (navigation guard). */
	interface Props {
		open: boolean;
		onConfirm: () => void;
		onCancel: () => void;
	}

	let { open = $bindable(false), onConfirm, onCancel }: Props = $props();

	function handleOpenChange(isOpen: boolean): void {
		if (!isOpen) onCancel();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Discard unsaved changes?</Dialog.Title>
			<Dialog.Description>
				You have edited company details that haven't been saved yet.
			</Dialog.Description>
		</Dialog.Header>

		<div
			class="mt-2 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950"
		>
			<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
			<p class="text-sm text-amber-800 dark:text-amber-200">
				Leaving now will discard your edits to the BIR registration, TIN, and ATP credentials.
			</p>
		</div>

		<Dialog.Footer class="mt-4">
			<Button type="button" variant="outline" onclick={onCancel}>Keep Editing</Button>
			<Button type="button" variant="destructive" onclick={onConfirm}>Discard Changes</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
