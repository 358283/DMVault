<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import * as Field from '$lib/shadcn/components/ui/field';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import * as Tabs from '$lib/shadcn/components/ui/tabs';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertCircle,
		IconAlertTriangle,
		IconArrowLeft,
		IconKey,
		IconShieldCheck
	} from '@tabler/icons-svelte';
	import * as wasm from '$lib/pkg/rust';
	import { generateUserSecret, hexToBytes, initWasm } from '$lib/features/files/crypto/vault';
	import RecoveryKeyAck from './RecoveryKeyAck.svelte';
	import { PASSWORD_MAX_LENGTH, type ResetPasswordFormData } from '../types';

	/** Own-row recovery material loaded server-side (encrypted blobs only). */
	interface RecoveryMaterial {
		recovery_encrypted_private_key: string;
		recovery_salt: string;
		recovery_nonce: string;
	}

	interface Props {
		form: SuperValidated<ResetPasswordFormData>;
		hasRecoveryKey: boolean;
		recoveryData: RecoveryMaterial | null;
	}

	let { form: validated, hasRecoveryKey, recoveryData }: Props = $props();

	let step = $state<'enter' | 'acknowledge'>('enter');
	let mode = $state<'fresh' | 'recovery'>(untrack(() => hasRecoveryKey) ? 'recovery' : 'fresh');
	/** Client-only - the recovery key itself is never submitted (zero-knowledge). */
	let recoveryKeyInput = $state('');
	/** The NEW one-time recovery key, shown on the acknowledge step. */
	let newRecoveryKey = $state('');
	let clientError = $state('');
	/** True while the WASM key operation runs (before the request is posted). */
	let securing = $state(false);
	/** True once the new recovery key was acknowledged and hidden fields hold the payload. */
	let keysReady = $state(false);

	const { form, errors, enhance, submitting, message } = superForm(
		untrack(() => validated),
		{
			onSubmit: async ({ cancel }) => {
				// New recovery key acknowledged - hidden payload fields are populated, post for real.
				if (keysReady) return;

				clientError = '';

				if ($form.password.length < 7) {
					clientError = 'Password must be at least 7 characters long.';
					cancel();
					return;
				}
				if ($form.password.length > PASSWORD_MAX_LENGTH) {
					clientError = 'Password is too long.';
					cancel();
					return;
				}
				if ($form.password !== $form.confirmPassword) {
					clientError = 'Passwords do not match.';
					cancel();
					return;
				}

				securing = true;
				try {
					if (mode === 'recovery') {
						if (!recoveryData) {
							clientError = 'No recovery key data found for this account. Use Fresh Start instead.';
							cancel();
							return;
						}
						const recoveryKey = recoveryKeyInput.trim();
						if (!recoveryKey) {
							clientError = 'Recovery key is required.';
							cancel();
							return;
						}

						// Re-wrap the EXISTING master key under the new password - all file
						// access is preserved. A wrong key fails the AES-GCM auth-tag check
						// inside WASM and surfaces as a clean error message.
						await initWasm();
						const result = wasm.recover_and_reencrypt_private_key(
							recoveryKey,
							recoveryData.recovery_salt,
							hexToBytes(recoveryData.recovery_encrypted_private_key),
							hexToBytes(recoveryData.recovery_nonce),
							$form.password
						);

						if (!result.success) {
							clientError = result.error_message || 'Recovery failed. Check your recovery key.';
							cancel();
							return;
						}

						$form.encrypted_private_key = result.encrypted_private_key_hex;
						$form.public_key = ''; // keypair unchanged, the server keeps the existing public key
						$form.pk_salt = result.salt;
						$form.pk_nonce = result.nonce_hex;
						$form.recovery_encrypted_private_key = result.recovery_encrypted_private_key_hex;
						$form.recovery_salt = result.recovery_salt;
						$form.recovery_nonce = result.recovery_nonce_hex;
						newRecoveryKey = result.new_recovery_key_hex;
					} else {
						// Fresh keypair - the new password derives the KEK (zero-knowledge:
						// only encrypted key material ever leaves the browser).
						const result = await generateUserSecret($form.password);

						if (!result.success || !result.draft || !result.recoveryKey) {
							clientError = result.error ?? 'Failed to generate encryption keys. Please try again.';
							cancel();
							return;
						}

						$form.encrypted_private_key = result.draft.encryptedPrivateKey;
						$form.public_key = result.draft.publicKey;
						$form.pk_salt = result.draft.pkSalt;
						$form.pk_nonce = result.draft.pkNonce;
						$form.recovery_encrypted_private_key = result.draft.recoveryEncryptedPrivateKey;
						$form.recovery_salt = result.draft.recoverySalt;
						$form.recovery_nonce = result.draft.recoveryNonce;
						newRecoveryKey = result.recoveryKey;
					}

					$form.mode = mode;
					step = 'acknowledge';
					cancel();
				} catch (e) {
					console.error('Secure key operation failed:', e);
					clientError = 'Failed to process the secure key update. Please try again.';
					cancel();
				} finally {
					securing = false;
				}
			}
		}
	);

	const passwordMismatch = $derived(
		$form.confirmPassword.length > 0 && $form.password !== $form.confirmPassword
	);
	const canSubmit = $derived(
		$form.password.length >= 7 &&
			$form.password.length <= PASSWORD_MAX_LENGTH &&
			$form.confirmPassword.length > 0 &&
			!passwordMismatch &&
			(mode !== 'recovery' || recoveryKeyInput.trim().length > 0) &&
			!securing &&
			!$submitting
	);

	function switchMode(next: string): void {
		mode = next as 'fresh' | 'recovery';
		clientError = '';
	}

	/** Back to the form - the payload invalidates and regenerates on the next submit. */
	function backToForm(): void {
		step = 'enter';
		keysReady = false;
		newRecoveryKey = '';
		clientError = '';
		$form.encrypted_private_key = '';
		$form.public_key = '';
		$form.pk_salt = '';
		$form.pk_nonce = '';
		$form.recovery_encrypted_private_key = '';
		$form.recovery_salt = '';
		$form.recovery_nonce = '';
	}
</script>

<div class="mx-auto flex w-full max-w-sm flex-col gap-6">
	{#if $message}
		<Alert.Root variant="destructive">
			<IconAlertCircle />
			<Alert.Description>{$message}</Alert.Description>
		</Alert.Root>
	{/if}

	<form method="POST" action="?/resetPassword" use:enhance>
		<!-- Key material payload (populated client-side after the WASM key operation) -->
		<input type="hidden" name="mode" value={$form.mode} />
		<input type="hidden" name="encrypted_private_key" bind:value={$form.encrypted_private_key} />
		<input type="hidden" name="public_key" bind:value={$form.public_key} />
		<input type="hidden" name="pk_salt" bind:value={$form.pk_salt} />
		<input type="hidden" name="pk_nonce" bind:value={$form.pk_nonce} />
		<input
			type="hidden"
			name="recovery_encrypted_private_key"
			bind:value={$form.recovery_encrypted_private_key}
		/>
		<input type="hidden" name="recovery_salt" bind:value={$form.recovery_salt} />
		<input type="hidden" name="recovery_nonce" bind:value={$form.recovery_nonce} />

		<Field.Group class={step === 'acknowledge' ? 'hidden' : undefined}>
			<div class="flex flex-col items-center gap-2 text-center">
				<div class="flex items-center gap-2">
					<IconKey class="size-6 text-primary" />
					<h1 class="text-2xl font-bold tracking-tight">Reset Your Password</h1>
				</div>
				<p class="text-sm text-balance text-muted-foreground">
					Choose a new password. It also re-secures the encryption keys that protect your files.
				</p>
			</div>

			<Tabs.Root value={mode} onValueChange={switchMode} class="w-full">
				<Tabs.List class="grid h-9 w-full grid-cols-2">
					<Tabs.Trigger value="recovery" disabled={!hasRecoveryKey}>Recovery Key</Tabs.Trigger>
					<Tabs.Trigger value="fresh">Fresh Start</Tabs.Trigger>
				</Tabs.List>
			</Tabs.Root>

			{#if mode === 'recovery'}
				<div
					class="rounded-lg border border-green-500/30 bg-green-500/10 p-3 text-xs text-green-600 dark:text-green-400"
				>
					<div class="mb-1 flex items-center gap-1.5 font-medium">
						<IconShieldCheck class="size-4 shrink-0" />
						File Access Preserved
					</div>
					Your recovery key unwraps your existing encryption key. Access to all shared files is kept.
				</div>

				<Field.Field>
					<Field.Label for="recovery_key_input">Recovery Key</Field.Label>
					<Input
						type="text"
						id="recovery_key_input"
						bind:value={recoveryKeyInput}
						placeholder="Enter your recovery key"
						class="font-mono text-xs"
						autocomplete="off"
						disabled={securing || $submitting}
					/>
				</Field.Field>
			{:else}
				<div
					class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400"
				>
					<div class="mb-1 flex items-center gap-1.5 font-medium">
						<IconAlertTriangle class="size-4 shrink-0" />
						New Encryption Keys
					</div>
					This generates a new encryption keypair. You will lose access to previously shared files until
					a teammate re-shares them.
				</div>
			{/if}

			{#if clientError}
				<Alert.Root variant="destructive">
					<IconAlertCircle />
					<Alert.Description>{clientError}</Alert.Description>
				</Alert.Root>
			{/if}

			<Field.Field data-invalid={$errors.password ? true : undefined}>
				<Field.Label for="password">New Password</Field.Label>
				<Input
					type="password"
					name="password"
					id="password"
					bind:value={$form.password}
					placeholder="Min. 7 characters"
					maxlength={PASSWORD_MAX_LENGTH}
					autocomplete="new-password"
					disabled={securing || $submitting}
					aria-invalid={$errors.password ? true : undefined}
				/>
				{#if $errors.password}
					<Field.Error>{$errors.password[0]}</Field.Error>
				{/if}
			</Field.Field>

			<Field.Field data-invalid={$errors.confirmPassword || passwordMismatch ? true : undefined}>
				<Field.Label for="confirmPassword">Confirm New Password</Field.Label>
				<Input
					type="password"
					name="confirmPassword"
					id="confirmPassword"
					bind:value={$form.confirmPassword}
					placeholder="Re-enter your new password"
					maxlength={PASSWORD_MAX_LENGTH}
					autocomplete="new-password"
					disabled={securing || $submitting}
					aria-invalid={$errors.confirmPassword || passwordMismatch ? true : undefined}
				/>
				{#if $errors.confirmPassword}
					<Field.Error>{$errors.confirmPassword[0]}</Field.Error>
				{:else if passwordMismatch}
					<Field.Error>Passwords do not match</Field.Error>
				{/if}
			</Field.Field>

			<Field.Field>
				<Button type="submit" disabled={!canSubmit} class="w-full">
					{#if securing}
						<Spinner data-icon="inline-start" />
						{mode === 'recovery' ? 'Verifying recovery key...' : 'Generating encryption keys...'}
					{:else}
						Continue
					{/if}
				</Button>
			</Field.Field>
		</Field.Group>

		{#if step === 'acknowledge'}
			<RecoveryKeyAck
				recoveryKey={newRecoveryKey}
				title="Save Your New Recovery Key"
				description={mode === 'recovery'
					? 'This reset rotated your recovery key - the old one stops working. If you forget your password again, this new key is the only way to recover your encrypted files.'
					: 'Your new encryption keys have been created. If you forget your password, this key is the only way to recover your encrypted files.'}
				submitting={$submitting}
				submitLabel="Reset Password"
				submittingLabel="Resetting password..."
				onacknowledge={() => {
					keysReady = true;
				}}
				onback={backToForm}
			/>
		{/if}
	</form>

	<div class="text-center">
		<a
			href="/login"
			class="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
		>
			<IconArrowLeft class="size-4" />
			Back to login
		</a>
	</div>
</div>
