<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconAlertTriangle, IconUserShield } from '@tabler/icons-svelte';
	import { getUserDisplayName, type AdminUser } from '../types';

	interface Props {
		open: boolean;
		user: AdminUser | null;
		/** Full role catalog (falls back to directory-observed roles). */
		availableRoles: string[];
		onClose: () => void;
	}

	let { open = $bindable(false), user, availableRoles, onClose }: Props = $props();

	let selectedRole = $state('');
	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);

	// Re-seed the picker every time the dialog opens for a (new) target.
	$effect(() => {
		if (open && user) {
			selectedRole = user.role;
			errorMessage = null;
		}
	});

	const unchanged = $derived(user !== null && selectedRole === user.role);
	const grantingSystemAdmin = $derived(
		selectedRole === 'System Admin' && user?.role !== 'System Admin'
	);

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) {
			selectedRole = '';
			errorMessage = null;
			onClose();
		}
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<form
			method="POST"
			action="?/changeRole"
			use:enhance={() => {
				submitting = true;
				errorMessage = null;
				const target = user;
				return async ({ result }) => {
					submitting = false;
					if (result.type === 'success') {
						toast.success('Role updated', {
							description: `${getUserDisplayName(target ?? { first_name: null, last_name: null })} is now ${selectedRole}.`
						});
						handleOpenChange(false);
						await invalidate('db:user-profiles');
					} else if (result.type === 'failure') {
						errorMessage =
							(result.data?.roleError as string | undefined) ?? 'Failed to change the role.';
					} else {
						errorMessage = 'An unexpected error occurred.';
					}
				};
			}}
		>
			<input type="hidden" name="user_id" value={user?.user_id ?? ''} />
			<input type="hidden" name="role" value={selectedRole} />

			<Dialog.Header>
				<Dialog.Title>Change Role</Dialog.Title>
				<Dialog.Description>
					Assign a new role to {user ? getUserDisplayName(user) : 'this user'}. Their permission
					grants update immediately at the next authorization check.
				</Dialog.Description>
			</Dialog.Header>

			<div class="mt-4 flex flex-col gap-4">
				<div class="flex items-center justify-between rounded-lg border bg-muted/40 p-3 text-sm">
					<span class="text-muted-foreground">Current role</span>
					<Badge variant="outline">{user?.role ?? 'N/A'}</Badge>
				</div>

				<div class="space-y-1.5">
					<label for="change-role-select" class="text-xs font-semibold text-muted-foreground">
						New role
					</label>
					<Select.Root
						type="single"
						value={selectedRole}
						onValueChange={(value: string) => {
							selectedRole = value;
						}}
					>
						<Select.Trigger id="change-role-select" class="w-full text-sm">
							{selectedRole || 'Select a role'}
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each availableRoles as role (role)}
									<Select.Item value={role} label={role} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>

				{#if grantingSystemAdmin}
					<div
						class="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950"
					>
						<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
						<p class="text-sm text-amber-800 dark:text-amber-200">
							System Admin grants full, unrestricted access, including every user's permissions and
							security settings. The change is recorded in the audit log.
						</p>
					</div>
				{/if}

				{#if errorMessage}
					<p class="text-sm text-destructive">{errorMessage}</p>
				{/if}
			</div>

			<Dialog.Footer class="mt-4">
				<Button
					type="button"
					variant="outline"
					onclick={() => handleOpenChange(false)}
					disabled={submitting}
				>
					Cancel
				</Button>
				<Button type="submit" disabled={submitting || unchanged || selectedRole === ''}>
					{#if submitting}
						<Spinner data-icon="inline-start" /> Saving…
					{:else}
						<IconUserShield data-icon="inline-start" /> Change Role
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
