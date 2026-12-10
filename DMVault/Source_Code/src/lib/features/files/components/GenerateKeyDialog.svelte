<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconKey,
		IconShieldLock,
		IconCopy,
		IconCheck,
		IconAlertTriangle
	} from '@tabler/icons-svelte';
	import { toast } from 'svelte-sonner';
	import {
		completeKeyBootstrap,
		generateUserSecret,
		type KeyBootstrapDraft
	} from '../crypto/vault';

	interface Props {
		open: boolean;
		mandatory?: boolean;
		onCompleted?: () => void;
	}

	let { open = $bindable(false), mandatory = false, onCompleted }: Props = $props();

	let step = $state<'password' | 'recovery'>('password');
	let password = $state('');
	let confirmPassword = $state('');
	let generating = $state(false);
	let errorMessage = $state<string | null>(null);

	let recoveryKey = $state<string | null>(null);
	let keyDraft = $state<KeyBootstrapDraft | null>(null);
	let copied = $state(false);
	let confirmedSaved = $state(false);
	let completing = $state(false);

	function handleOpenChange(isOpen: boolean): void {
		if (mandatory && !isOpen) {
			return;
		}
		open = isOpen;
		if (!isOpen) {
			resetForm();
		}
	}

	function resetForm(): void {
		step = 'password';
		password = '';
		confirmPassword = '';
		generating = false;
		errorMessage = null;
		recoveryKey = null;
		keyDraft = null;
		copied = false;
		confirmedSaved = false;
		completing = false;
	}

	async function submitPassword(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!password || generating) return;
		if (password.length < 8) {
			errorMessage = 'Password must be at least 8 characters long.';
			return;
		}
		if (password !== confirmPassword) {
			errorMessage = 'Passwords do not match.';
			return;
		}

		generating = true;
		errorMessage = null;

		const result = await generateUserSecret(password);
		generating = false;

		if (result.success && result.recoveryKey && result.draft) {
			recoveryKey = result.recoveryKey;
			keyDraft = result.draft;
			step = 'recovery';
		} else {
			errorMessage = result.error ?? 'Failed to generate encryption keys.';
		}
	}

	async function copyRecoveryKey(): Promise<void> {
		if (!recoveryKey) return;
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

	async function completeKeySetup(): Promise<void> {
		if (!confirmedSaved || !keyDraft || completing) return;
		completing = true;
		errorMessage = null;
		const result = await completeKeyBootstrap(keyDraft, password, { autoUnlock: true });
		completing = false;
		if (!result.success) {
			errorMessage = result.error ?? 'Failed to save encryption keys.';
			return;
		}
		toast.success('Encryption keys generated successfully!');
		open = false;
		resetForm();
		onCompleted?.();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content
		class="sm:max-w-md"
		showCloseButton={false}
		interactOutsideBehavior={mandatory ? 'ignore' : 'close'}
		escapeKeydownBehavior={mandatory ? 'ignore' : 'close'}
	>
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2 text-primary">
				{#if step === 'password'}
					<IconKey class="size-5" />
					Setup Encryption Keys
				{:else}
					<IconShieldLock class="size-5 text-amber-500" />
					Save Recovery Key
				{/if}
			</Dialog.Title>
			<Dialog.Description>
				{#if step === 'password'}
					Create an <strong>encryption vault password</strong>. It is separate from your DMVault
					login password and never leaves this browser. It derives the key that encrypts your
					zero-knowledge master keypair.
				{:else}
					Your encryption keys have been created! Save your recovery key in a safe place. If you
					forget your password, this is the only way to recover encrypted files.
				{/if}
			</Dialog.Description>
		</Dialog.Header>

		{#if step === 'password'}
			<form onsubmit={submitPassword} class="mt-2 space-y-4">
				<div class="space-y-2">
					<Label for="vault-password">Encryption Vault Password</Label>
					<Input
						id="vault-password"
						type="password"
						bind:value={password}
						disabled={generating}
						placeholder="Create a separate vault password"
						autocomplete="new-password"
						required
					/>
				</div>

				<div class="space-y-2">
					<Label for="confirm-vault-password">Confirm Encryption Vault Password</Label>
					<Input
						id="confirm-vault-password"
						type="password"
						bind:value={confirmPassword}
						disabled={generating}
						placeholder="Re-enter your vault password"
						autocomplete="new-password"
						required
					/>
				</div>

				{#if errorMessage}
					<p class="text-sm text-destructive">{errorMessage}</p>
				{/if}

				<Dialog.Footer>
					<Button
						type="submit"
						disabled={generating || !password || !confirmPassword}
						class="w-full"
					>
						{#if generating}
							<Spinner data-icon="inline-start" /> Generating Keys…
						{:else}
							Generate Keys
						{/if}
					</Button>
				</Dialog.Footer>
			</form>
		{:else}
			<div class="mt-2 space-y-4">
				{#if errorMessage}
					<p class="text-sm text-destructive">{errorMessage}</p>
				{/if}
				<div
					class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400"
				>
					<div class="mb-1 flex items-center gap-1.5 font-medium">
						<IconAlertTriangle class="size-4 shrink-0" />
						Important Backup Requirement
					</div>
					Store this key in a secure password manager or physical safe. It cannot be displayed again after
					closing this window.
				</div>

				<div class="space-y-1.5">
					<Label>Your Recovery Key</Label>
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

				<Dialog.Footer>
					<Button
						type="button"
						onclick={completeKeySetup}
						disabled={!confirmedSaved || completing}
						class="w-full sm:w-auto"
					>
						{#if completing}
							<Spinner data-icon="inline-start" /> Saving Key Setup…
						{:else}
							Finish Key Setup
						{/if}
					</Button>
				</Dialog.Footer>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
