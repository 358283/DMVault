<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconAlertTriangle } from '@tabler/icons-svelte';
	import type { AccessRole } from '../types';

	interface Props {
		open: boolean;
		role: AccessRole | null;
		submitting: boolean;
		error?: string | null;
		onconfirm: () => void;
		oncancel: () => void;
	}

	let {
		open = $bindable(false),
		role,
		submitting,
		error = null,
		onconfirm,
		oncancel
	}: Props = $props();

	function handleOpenChange(isOpen: boolean): void {
		if (!isOpen) oncancel();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Delete Custom Role Preset</Dialog.Title>
			<Dialog.Description>
				This permanently removes the role template and its preset bindings. This action cannot be
				undone.
			</Dialog.Description>
		</Dialog.Header>

		<div
			class="mt-2 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950"
		>
			<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-red-600 dark:text-red-400" />
			<p class="text-sm text-red-800 dark:text-red-200">
				Deleting <strong>"{role?.name}"</strong> is blocked while any user is still assigned to it. Users
				already assigned keep nothing, so reassign them first.
			</p>
		</div>

		{#if error}
			<p class="mt-3 text-sm text-destructive">{error}</p>
		{/if}

		<Dialog.Footer class="mt-4">
			<Button type="button" variant="outline" onclick={oncancel} disabled={submitting}>
				Cancel
			</Button>
			<Button type="button" variant="destructive" onclick={onconfirm} disabled={submitting}>
				{#if submitting}
					<Spinner data-icon="inline-start" />
					Deleting…
				{:else}
					Delete Preset
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
