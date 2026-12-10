<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconAlertTriangle, IconLoader2, IconTrash } from '@tabler/icons-svelte';
	import { getUserDisplayName, type AdminUser } from '../types';

	interface Props {
		/** Null closes the dialog. */
		user: AdminUser | null;
		submitting: boolean;
		onSubmittingChange: (submitting: boolean) => void;
		onDeleted: (name: string) => void;
		onCancel: () => void;
	}

	let { user, submitting, onSubmittingChange, onDeleted, onCancel }: Props = $props();

	let confirmation = $state('');

	$effect(() => {
		// Reset the typed confirmation whenever a different user is targeted.
		void user?.user_id;
		confirmation = '';
	});

	const userName = $derived(user ? getUserDisplayName(user) : '');
	const confirmed = $derived(confirmation === 'DELETE');

	function handleOpenChange(open: boolean): void {
		if (!open) onCancel();
	}
</script>

<Dialog.Root open={user !== null} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		{#if user}
			<Dialog.Header>
				<Dialog.Title class="flex items-center gap-2 text-destructive">
					<IconTrash class="size-4" />
					Permanently Delete Account
				</Dialog.Title>
				<Dialog.Description>
					This action is <strong>irreversible</strong>. {userName}'s account, personal
					details, encryption keys, and permission grants will be permanently removed and
					cannot be recovered.
				</Dialog.Description>
			</Dialog.Header>

			<div
				class="mt-2 flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4"
			>
				<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-destructive" />
				<div class="min-w-0 text-sm">
					<p class="font-medium text-destructive">{userName}</p>
					<p class="mt-1 text-destructive/80">
						Their files, invoices, payments, tasks, and audit history are preserved. Their
						name is kept on those records as a snapshot, but they will no longer be able to
						sign in.
					</p>
				</div>
			</div>

			<form
				method="POST"
				action="?/deleteUser"
				use:enhance={() => {
					onSubmittingChange(true);
					return async ({ result, update }) => {
						onSubmittingChange(false);
						if (result.type === 'success') {
							const name =
								(result.data as { deletedName?: string } | undefined)?.deletedName ?? userName;
							await invalidate('db:user-profiles');
							await update();
							onDeleted(name);
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { deleteError?: string } | undefined)?.deleteError ??
									'Failed to delete the account.'
							);
						} else {
							toast.error('An unexpected error occurred.');
						}
					};
				}}
			>
				<input type="hidden" name="user_id" value={user.user_id} />

				<div class="mt-4 space-y-2">
					<Label for="delete-confirmation" class="text-sm">
						Type <span class="font-mono font-semibold text-destructive">DELETE</span> to confirm
					</Label>
					<Input
						id="delete-confirmation"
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
							Delete Account
						{/if}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
