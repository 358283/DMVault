<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { IconAlertTriangle } from '@tabler/icons-svelte';

	/**
	 * Final confirmation for a full system restore. Also chooses whether the
	 * storage schema metadata (bucket/object rows) is rebuilt, needed for
	 * disaster recovery onto a fresh project, skippable for data rollbacks.
	 */
	interface Props {
		open: boolean;
		folder: string;
		onCancel: () => void;
	}

	let { open = $bindable(false), folder, onCancel }: Props = $props();

	let restoring = $state(false);
	let includeStorage = $state('true');

	const includeStorageLabel = $derived(
		includeStorage === 'true' ? 'Yes - full disaster recovery' : 'No - app data only'
	);

	function handleOpenChange(isOpen: boolean): void {
		if (!isOpen) onCancel();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Restore system to this snapshot?</Dialog.Title>
			<Dialog.Description>
				This overwrites live database tables and re-syncs stored files from Cloudflare R2.
			</Dialog.Description>
		</Dialog.Header>

		<div class="rounded-lg border bg-muted px-3 py-2.5 text-center font-mono text-sm font-semibold">
			{folder}
		</div>

		<div
			class="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4"
		>
			<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-destructive" />
			<p class="text-sm text-destructive">
				This operation is destructive and irreversible. All changes made after this snapshot will be
				permanently lost.
			</p>
		</div>

		<div class="space-y-2">
			<Label for="restore-include-storage">Include storage metadata</Label>
			<Select.Root type="single" bind:value={includeStorage}>
				<Select.Trigger id="restore-include-storage" class="w-full">
					{includeStorageLabel}
				</Select.Trigger>
				<Select.Content>
					<Select.Group>
						<Select.Item value="true">Yes - full disaster recovery</Select.Item>
						<Select.Item value="false">No - app data only</Select.Item>
					</Select.Group>
				</Select.Content>
			</Select.Root>
			<p class="text-xs text-muted-foreground">
				Storage metadata rebuilds bucket/file records so restored files stay visible in the app.
			</p>
		</div>

		<Dialog.Footer class="mt-2">
			<Button type="button" variant="outline" onclick={onCancel} disabled={restoring}>
				Cancel
			</Button>
			<form
				method="POST"
				action="?/triggerRecovery"
				use:enhance={() => {
					restoring = true;
					return async ({ result, update }) => {
						restoring = false;
						open = false;
						if (result.type === 'success') {
							toast.success('Recovery workflow started.', {
								description: 'The system is being restored in the background.'
							});
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { message?: string } | undefined)?.message ??
									'Failed to start the recovery.'
							);
						} else {
							toast.error('An unexpected response occurred.');
						}
						await update({ reset: false });
					};
				}}
			>
				<input type="hidden" name="backupFolder" value={folder} />
				<input type="hidden" name="includeStorage" value={includeStorage} />
				<Button type="submit" variant="destructive" disabled={restoring}>
					{restoring ? 'Starting…' : 'Confirm Restore'}
				</Button>
			</form>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
