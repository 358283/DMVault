<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import * as Field from '$lib/shadcn/components/ui/field';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertCircle,
		IconAlertTriangle,
		IconCheck,
		IconCopy,
		IconShieldCheck
	} from '@tabler/icons-svelte';
	import { toast } from 'svelte-sonner';
	import { generateUserSecret } from '$lib/features/files/crypto/vault';
	import { PASSWORD_MAX_LENGTH, type SetupAccountFormData } from '../types';

	let { form: validated }: { form: SuperValidated<SetupAccountFormData> } = $props();

	let step = $state<'password' | 'recovery'>('password');
	let generating = $state(false);
	let clientError = $state('');
	let recoveryKey = $state('');
	let copied = $state(false);
	let confirmedSaved = $state(false);
	/** True once the recovery key was acknowledged and hidden key fields hold the payload. */
	let keysReady = $state(false);

	const { form, errors, enhance, submitting, message } = superForm(
		untrack(() => validated),
		{
			onSubmit: async ({ cancel }) => {
				// Recovery key acknowledged - the hidden key fields are populated, post for real.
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

				// The login password also derives the encryption keys (zero-knowledge:
				// only encrypted key material ever leaves the browser).
				generating = true;
				const result = await generateUserSecret($form.password);
				generating = false;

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

				recoveryKey = result.recoveryKey;
				step = 'recovery';
				cancel();
			}
		}
	);

	let passwordMismatch = $derived(
		$form.confirmPassword.length > 0 && $form.password !== $form.confirmPassword
	);

	async function copyRecoveryKey(): Promise<void> {
		try {
			await navigator.clipboard.writeText(recoveryKey);
			copied = true;
			toast.success('Recovery key copied to clipboard');
			setTimeout(() => {
				copied = false;
			}, 2500);
		} catch {
			toast.error('Failed to copy recovery key to clipboard');
		}
	}

	/** Regenerate keys - changing the password invalidates the previous payload. */
	function backToPassword(): void {
		step = 'password';
		keysReady = false;
		recoveryKey = '';
		confirmedSaved = false;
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

	<form method="POST" action="?/setupAccount" use:enhance>
		<!-- Key material payload (populated client-side after WASM key generation) -->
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

		<Field.Group class={step === 'recovery' ? 'hidden' : undefined}>
			<div class="flex flex-col items-center gap-2 text-center">
				<div class="flex items-center gap-2">
					<IconShieldCheck class="size-6 text-primary" />
					<h1 class="text-2xl font-bold tracking-tight">Set Up Your Account</h1>
				</div>
				<p class="text-sm text-balance text-muted-foreground">
					Choose a password to secure your account. This will also generate your encryption keys for
					file security.
				</p>
			</div>

			{#if clientError}
				<Alert.Root variant="destructive">
					<IconAlertCircle />
					<Alert.Description>{clientError}</Alert.Description>
				</Alert.Root>
			{/if}

			<Field.Field data-invalid={$errors.password ? true : undefined}>
				<Field.Label for="password">Password</Field.Label>
				<Input
					type="password"
					name="password"
					id="password"
					bind:value={$form.password}
					placeholder="Min. 7 characters"
					maxlength={PASSWORD_MAX_LENGTH}
					autocomplete="new-password"
					disabled={generating || $submitting}
					aria-invalid={$errors.password ? true : undefined}
				/>
				{#if $errors.password}
					<Field.Error>{$errors.password[0]}</Field.Error>
				{/if}
			</Field.Field>

			<Field.Field data-invalid={$errors.confirmPassword || passwordMismatch ? true : undefined}>
				<Field.Label for="confirmPassword">Confirm Password</Field.Label>
				<Input
					type="password"
					name="confirmPassword"
					id="confirmPassword"
					bind:value={$form.confirmPassword}
					placeholder="Re-enter your password"
					maxlength={PASSWORD_MAX_LENGTH}
					autocomplete="new-password"
					disabled={generating || $submitting}
					aria-invalid={$errors.confirmPassword || passwordMismatch ? true : undefined}
				/>
				{#if $errors.confirmPassword}
					<Field.Error>{$errors.confirmPassword[0]}</Field.Error>
				{:else if passwordMismatch}
					<Field.Error>Passwords do not match</Field.Error>
				{/if}
			</Field.Field>

			<div class="rounded-md bg-muted/50 p-3">
				<p class="text-xs text-muted-foreground">
					<strong>Important:</strong> Your password is used to generate the encryption keys that protect
					your files. Keep it safe. It cannot be recovered if lost.
				</p>
			</div>

			<Field.Field>
				<Button
					type="submit"
					disabled={generating ||
						$submitting ||
						passwordMismatch ||
						!$form.password ||
						!$form.confirmPassword}
					class="w-full"
				>
					{#if generating}
						<Spinner data-icon="inline-start" />
						Generating encryption keys...
					{:else}
						Continue
					{/if}
				</Button>
			</Field.Field>
		</Field.Group>

		{#if step === 'recovery'}
			<Field.Group>
				<div class="flex flex-col items-center gap-2 text-center">
					<div class="flex items-center gap-2">
						<IconAlertTriangle class="size-6 text-amber-500" />
						<h1 class="text-2xl font-bold tracking-tight">Save Your Recovery Key</h1>
					</div>
					<p class="text-sm text-balance text-muted-foreground">
						Your encryption keys have been created. If you forget your password, this key is the
						only way to recover your encrypted files.
					</p>
				</div>

				<div
					class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400"
				>
					<div class="mb-1 flex items-center gap-1.5 font-medium">
						<IconAlertTriangle class="size-4 shrink-0" />
						Important Backup Requirement
					</div>
					Store this key in a secure password manager or physical safe. It cannot be displayed again after
					you complete setup.
				</div>

				<div class="space-y-1.5">
					<span class="text-sm leading-none font-medium">Your Recovery Key</span>
					<div class="flex items-center gap-2">
						<code
							class="flex-1 rounded border bg-muted px-3 py-2 font-mono text-xs break-all select-all"
						>
							{recoveryKey}
						</code>
						<Button
							type="button"
							variant="outline"
							size="icon"
							onclick={copyRecoveryKey}
							title="Copy Recovery Key"
						>
							{#if copied}
								<IconCheck class="size-4 text-green-500" />
							{:else}
								<IconCopy class="size-4" />
							{/if}
						</Button>
					</div>
				</div>

				<label class="flex cursor-pointer items-start gap-2.5 pt-1 text-xs select-none">
					<input
						type="checkbox"
						bind:checked={confirmedSaved}
						class="mt-0.5 rounded border-muted-foreground/30 accent-primary"
					/>
					<span class="text-muted-foreground">
						I have copied and securely saved my Recovery Key offline.
					</span>
				</label>

				<Field.Field>
					<Button
						type="submit"
						onclick={() => {
							keysReady = true;
						}}
						disabled={!confirmedSaved || $submitting}
						class="w-full"
					>
						{#if $submitting}
							<Spinner data-icon="inline-start" />
							Setting up account...
						{:else}
							Complete Setup
						{/if}
					</Button>
					<Button
						type="button"
						variant="ghost"
						onclick={backToPassword}
						disabled={$submitting}
						class="w-full"
					>
						Back
					</Button>
				</Field.Field>
			</Field.Group>
		{/if}
	</form>
</div>
