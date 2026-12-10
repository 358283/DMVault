<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconAlertTriangle, IconArchive, IconRestore } from '@tabler/icons-svelte';

	interface Props {
		open: boolean;
		userName: string;
		/** True when the account is currently active → the action archives it. */
		isActive: boolean;
		submitting: boolean;
		onConfirm: () => void;
		onCancel: () => void;
	}

	let {
		open = $bindable(false),
		userName,
		isActive,
		submitting,
		onConfirm,
		onCancel
	}: Props = $props();

	function handleOpenChange(isOpen: boolean): void {
		if (!isOpen) onCancel();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{isActive ? 'Archive this account?' : 'Restore this account?'}</Dialog.Title>
			<Dialog.Description>
				{isActive
					? `${userName} will immediately lose access to the admin panel. Their files, audit trail, and profile are preserved.`
					: `${userName} will regain access to the admin panel with their previous role and permissions.`}
			</Dialog.Description>
		</Dialog.Header>

		{#if isActive}
			<div
				class="mt-2 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950"
			>
				<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
				<p class="text-sm text-amber-800 dark:text-amber-200">
					Active sessions aren't revoked instantly. The account is blocked at the next auth check.
					The action is recorded in the audit log.
				</p>
			</div>
		{/if}

		<Dialog.Footer class="mt-4">
			<Button type="button" variant="outline" onclick={onCancel} disabled={submitting}>
				Cancel
			</Button>
			<Button
				type="button"
				variant={isActive ? 'destructive' : 'default'}
				onclick={onConfirm}
				disabled={submitting}
				class="gap-1.5"
			>
				{#if isActive}
					<IconArchive class="size-4" />
					Archive Account
				{:else}
					<IconRestore class="size-4" />
					Restore Account
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
