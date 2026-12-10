<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { enhance } from '$app/forms';
	import { IconAlertTriangle, IconMailCheck, IconMailForward } from '@tabler/icons-svelte';
	import { getUserDisplayName, type AdminUser } from '../types';

	interface Props {
		open: boolean;
		user: AdminUser | null;
		onClose: () => void;
	}

	let { open = $bindable(false), user, onClose }: Props = $props();

	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);
	let emailedTo = $state<string | null>(null);

	// Reset the wizard every time the dialog opens for a (new) target.
	$effect(() => {
		if (open) {
			errorMessage = null;
			emailedTo = null;
		}
	});

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) {
			errorMessage = null;
			emailedTo = null;
			onClose();
		}
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		{#if emailedTo}
			<!-- Phase 2: the link was emailed straight to the user -->
			<Dialog.Header>
				<Dialog.Title>Reset email sent</Dialog.Title>
				<Dialog.Description>
					A password reset link is on its way to {user ? getUserDisplayName(user) : 'the user'}.
				</Dialog.Description>
			</Dialog.Header>

			<div class="mt-4 flex flex-col gap-3">
				<div
					class="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4"
				>
					<IconMailCheck class="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
					<p class="text-sm break-all text-emerald-800 dark:text-emerald-200">
						Email sent to <strong>{emailedTo}</strong>. The link is single-use and time-limited.
					</p>
				</div>
				<p class="text-xs text-muted-foreground">
					The link opens the password reset page. If the user enters their recovery key there,
					access to encrypted files is preserved. Otherwise, fresh keys are generated.
				</p>
			</div>

			<Dialog.Footer class="mt-4">
				<Button type="button" onclick={() => handleOpenChange(false)}>Done</Button>
			</Dialog.Footer>
		{:else}
			<!-- Phase 1: confirm + send the reset email -->
			<form
				method="POST"
				action="?/resetPassword"
				use:enhance={() => {
					submitting = true;
					errorMessage = null;
					return async ({ result }) => {
						submitting = false;
						if (result.type === 'success' && typeof result.data?.emailedTo === 'string') {
							emailedTo = result.data.emailedTo;
						} else if (result.type === 'failure') {
							errorMessage =
								(result.data?.resetError as string | undefined) ??
								'Failed to send the reset email.';
						} else {
							errorMessage = 'An unexpected error occurred.';
						}
					};
				}}
			>
				<input type="hidden" name="user_id" value={user?.user_id ?? ''} />

				<Dialog.Header>
					<Dialog.Title>Reset Password</Dialog.Title>
					<Dialog.Description>
						Email a password reset link to
						{user ? getUserDisplayName(user) : 'this user'}
						{user?.email ? ` (${user.email})` : ''}. Their current password stops working once the
						reset is completed.
					</Dialog.Description>
				</Dialog.Header>

				<div
					class="mt-2 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950"
				>
					<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
					<p class="text-sm text-amber-800 dark:text-amber-200">
						Encrypted files stay accessible only if the user confirms their recovery key during the
						reset. Without it, fresh encryption keys are generated and old files can no longer be
						decrypted. The action is recorded in the audit log.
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
					<Button type="submit" disabled={submitting}>
						{#if submitting}
							<Spinner data-icon="inline-start" /> Sending…
						{:else}
							<IconMailForward data-icon="inline-start" /> Send Reset Email
						{/if}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
