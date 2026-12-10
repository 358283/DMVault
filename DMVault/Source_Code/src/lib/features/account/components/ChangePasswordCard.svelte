<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Field from '$lib/shadcn/components/ui/field';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconAlertCircle, IconLock } from '@tabler/icons-svelte';
	import * as wasm from '$lib/pkg/rust';
	import { hexToBytes, initWasm } from '$lib/features/files/crypto/vault';
	import type { ChangePasswordData } from '../types';

	interface KeyMaterial {
		encrypted_private_key: string;
		pk_salt: string;
		pk_nonce: string;
	}

	interface Props {
		form: SuperValidated<ChangePasswordData>;
		userSecret: KeyMaterial | null;
	}

	let { form: validated, userSecret }: Props = $props();

	let confirmNewPassword = $state('');
	let clientError = $state('');
	/** True while the WASM key re-wrap runs (before the request is posted). */
	let securing = $state(false);

	const { form, errors, enhance, submitting, message } = superForm(
		untrack(() => validated),
		{
			resetForm: true,
			onSubmit: async ({ formData, cancel }) => {
				clientError = '';

				if (!userSecret) {
					clientError = 'Encryption keys are not configured for this account.';
					cancel();
					return;
				}
				if ($form.new_password !== confirmNewPassword) {
					clientError = 'New password and confirmation do not match.';
					cancel();
					return;
				}

				// Re-wrap the master key under the NEW password. This also proves the
				// current password client-side (AES-GCM auth-tag check) before the
				// server re-verifies it against Supabase Auth.
				securing = true;
				try {
					await initWasm();
					const result = wasm.re_encrypt_private_key(
						$form.current_password,
						userSecret.pk_salt,
						hexToBytes(userSecret.encrypted_private_key),
						hexToBytes(userSecret.pk_nonce),
						$form.new_password
					);

					if (!result.success) {
						clientError = result.error_message || 'Current password is incorrect.';
						cancel();
						return;
					}

					formData.set('encrypted_private_key', result.encrypted_private_key_hex);
					formData.set('pk_salt', result.salt);
					formData.set('pk_nonce', result.nonce_hex);
				} catch (e) {
					console.error('Key re-wrap failed:', e);
					clientError = 'Failed to process the secure key update. Please try again.';
					cancel();
				} finally {
					securing = false;
				}
			},
			onResult: ({ result }) => {
				if (result.type === 'success') {
					confirmNewPassword = '';
					toast.success('Password changed', {
						description: 'Other devices were signed out - this device stays signed in.'
					});
				}
			}
		}
	);

	const passwordMismatch = $derived(
		confirmNewPassword.length > 0 && $form.new_password !== confirmNewPassword
	);
	const canSubmit = $derived(
		userSecret !== null &&
			$form.current_password.length >= 7 &&
			$form.new_password.length >= 7 &&
			confirmNewPassword.length > 0 &&
			!passwordMismatch &&
			!securing &&
			!$submitting
	);
</script>

<Card.Root>
	<Card.Header>
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
				<IconLock class="size-5 text-primary" />
			</div>
			<div>
				<Card.Title>Change Password</Card.Title>
				<Card.Description>
					Updates your login password and securely re-wraps your encryption key. Other devices are
					signed out automatically.
				</Card.Description>
			</div>
		</div>
	</Card.Header>

	<form method="POST" action="?/changePassword" use:enhance>
		<Card.Content class="space-y-4">
			{#if !userSecret}
				<Alert.Root variant="destructive">
					<IconAlertCircle />
					<Alert.Description>
						Encryption keys are not configured for this account - password change is unavailable.
					</Alert.Description>
				</Alert.Root>
			{/if}

			{#if clientError || ($message && !$message.startsWith('Password changed'))}
				<Alert.Root variant="destructive">
					<IconAlertCircle />
					<Alert.Description>{clientError || $message}</Alert.Description>
				</Alert.Root>
			{/if}

			<Field.Group>
				<Field.Field data-invalid={$errors.current_password ? true : undefined}>
					<Field.Label for="current_password">Current Password</Field.Label>
					<Input
						type="password"
						id="current_password"
						name="current_password"
						maxlength={128}
						bind:value={$form.current_password}
						placeholder="Enter your current password"
						autocomplete="current-password"
						disabled={securing || $submitting || !userSecret}
					/>
					{#if $errors.current_password}
						<Field.Error>{$errors.current_password[0]}</Field.Error>
					{/if}
				</Field.Field>

				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<Field.Field data-invalid={$errors.new_password ? true : undefined}>
						<Field.Label for="new_password">New Password</Field.Label>
						<Input
							type="password"
							id="new_password"
							name="new_password"
							maxlength={128}
							bind:value={$form.new_password}
							placeholder="Min. 7 characters"
							autocomplete="new-password"
							disabled={securing || $submitting || !userSecret}
						/>
						{#if $errors.new_password}
							<Field.Error>{$errors.new_password[0]}</Field.Error>
						{/if}
					</Field.Field>

					<Field.Field data-invalid={passwordMismatch ? true : undefined}>
						<Field.Label for="confirm_new_password">Confirm New Password</Field.Label>
						<Input
							type="password"
							id="confirm_new_password"
							maxlength={128}
							bind:value={confirmNewPassword}
							placeholder="Re-enter new password"
							autocomplete="new-password"
							disabled={securing || $submitting || !userSecret}
						/>
						{#if passwordMismatch}
							<Field.Error>Passwords do not match</Field.Error>
						{/if}
					</Field.Field>
				</div>
			</Field.Group>
		</Card.Content>

		<Card.Footer class="justify-end">
			<Button type="submit" disabled={!canSubmit}>
				{#if securing}
					<Spinner data-icon="inline-start" />
					Securing keys…
				{:else if $submitting}
					<Spinner data-icon="inline-start" />
					Changing password…
				{:else}
					Change Password
				{/if}
			</Button>
		</Card.Footer>
	</form>
</Card.Root>
