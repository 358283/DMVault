<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertTriangle,
		IconCheck,
		IconCopy,
		IconKey,
		IconRefresh
	} from '@tabler/icons-svelte';
	import * as wasm from '$lib/pkg/rust';
	import { hexToBytes, initWasm } from '$lib/features/files/crypto/vault';

	interface KeyMaterial {
		encrypted_private_key: string;
		pk_salt: string;
		pk_nonce: string;
	}

	interface Props {
		hasRecoveryKey: boolean;
		recoveryConfirmedAt: string | null;
		userSecret: KeyMaterial | null;
	}

	let { hasRecoveryKey: initialHasKey, recoveryConfirmedAt, userSecret }: Props = $props();

	// Local mirror, flips to true once a regeneration completes on this page.
	let hasRecoveryKey = $state(untrack(() => initialHasKey));

	type Phase = 'idle' | 'password' | 'display';
	let phase = $state<Phase>('idle');
	let password = $state('');
	let working = $state(false);
	let errorMessage = $state('');
	let recoveryKey = $state('');
	let copied = $state(false);
	let confirmedSaved = $state(false);

	const confirmedLabel = $derived(
		recoveryConfirmedAt
			? new Date(recoveryConfirmedAt).toLocaleDateString('en-US', {
					month: 'short',
					day: 'numeric',
					year: 'numeric'
				})
			: null
	);

	function cancel(): void {
		phase = 'idle';
		password = '';
		errorMessage = '';
	}

	async function copyKey(): Promise<void> {
		try {
			await navigator.clipboard.writeText(recoveryKey);
			copied = true;
			toast.success('Recovery key copied to clipboard');
			setTimeout(() => (copied = false), 2500);
		} catch {
			toast.error('Failed to copy recovery key.');
		}
	}

	function finish(): void {
		phase = 'idle';
		recoveryKey = '';
		confirmedSaved = false;
		hasRecoveryKey = true;
	}
</script>

<Card.Root>
	<Card.Header>
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
				<IconKey class="size-5 text-primary" />
			</div>
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-center gap-2">
					<Card.Title>Recovery Key</Card.Title>
					{#if hasRecoveryKey}
						<Badge
							variant="outline"
							class="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
						>
							<IconCheck class="size-3" />
							Active
						</Badge>
					{:else}
						<Badge
							variant="outline"
							class="gap-1 border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
						>
							<IconAlertTriangle class="size-3" />
							Not Configured
						</Badge>
					{/if}
				</div>
				<Card.Description>
					{#if hasRecoveryKey}
						Your account recovery key is set{confirmedLabel ? ` (saved ${confirmedLabel})` : ''}.
						Regenerating invalidates the old key.
					{:else}
						Generate a recovery key to regain access to your encrypted files if you forget your
						password.
					{/if}
				</Card.Description>
			</div>
		</div>
	</Card.Header>

	<Card.Content class="space-y-4">
		{#if phase === 'display'}
			<Alert.Root class="border-amber-500/30 bg-amber-500/10">
				<IconAlertTriangle class="text-amber-600 dark:text-amber-400" />
				<Alert.Description class="text-amber-800 dark:text-amber-200">
					Store this key somewhere safe. It will <strong>never be shown again</strong>. Your old
					recovery key stopped working the moment this one was created.
				</Alert.Description>
			</Alert.Root>

			<div class="space-y-1.5">
				<span class="text-sm leading-none font-medium">Your New Recovery Key</span>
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
						onclick={copyKey}
						title="Copy Recovery Key"
					>
						{#if copied}
							<IconCheck class="size-4 text-emerald-500" />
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
					I have copied and securely saved my new Recovery Key offline.
				</span>
			</label>

			<div class="flex justify-end">
				<Button size="sm" onclick={finish} disabled={!confirmedSaved}>Done</Button>
			</div>
		{:else if phase === 'password'}
			<form
				method="POST"
				action="?/regenerateRecoveryKey"
				onsubmit={async (event) => {
					event.preventDefault();
					if (!userSecret) {
						errorMessage = 'Encryption keys are not configured for this account.';
						return;
					}
					if (password.length < 7) {
						errorMessage = 'Enter your password (at least 7 characters).';
						return;
					}

					working = true;
					errorMessage = '';
					try {
						await initWasm();
						const result = wasm.generate_recovery_key_for_existing(
							password,
							userSecret.pk_salt,
							hexToBytes(userSecret.encrypted_private_key),
							hexToBytes(userSecret.pk_nonce)
						);

						if (!result.success) {
							errorMessage = result.error_message || 'Password is incorrect.';
							return;
						}

						// Persist the new recovery wrap (RLS own-row update).
						const body = new FormData();
						body.set('recovery_encrypted_private_key', result.recovery_encrypted_private_key_hex);
						body.set('recovery_salt', result.recovery_salt);
						body.set('recovery_nonce', result.recovery_nonce_hex);

						const response = await fetch('?/regenerateRecoveryKey', { method: 'POST', body });
						if (!response.ok) {
							errorMessage = 'Failed to save the recovery key. Please try again.';
							return;
						}

						recoveryKey = result.recovery_key_hex;
						password = '';
						phase = 'display';
					} catch (e) {
						console.error('Recovery key regeneration failed:', e);
						errorMessage = 'Something went wrong. Please try again.';
					} finally {
						working = false;
					}
				}}
			>
				<div class="space-y-3">
					<div class="space-y-1.5">
						<label for="recovery_password" class="text-sm leading-none font-medium">
							Confirm with your password
						</label>
						<Input
							id="recovery_password"
							maxlength={128}
							type="password"
							placeholder="Enter your password"
							autocomplete="current-password"
							bind:value={password}
							disabled={working}
						/>
					</div>

					{#if errorMessage}
						<Alert.Root variant="destructive">
							<IconAlertTriangle />
							<Alert.Description>{errorMessage}</Alert.Description>
						</Alert.Root>
					{/if}

					<div class="flex gap-2">
						<Button type="submit" size="sm" disabled={working || password.length < 7}>
							{#if working}
								<Spinner data-icon="inline-start" />
								Generating…
							{:else}
								{hasRecoveryKey ? 'Regenerate' : 'Generate'} Key
							{/if}
						</Button>
						<Button type="button" variant="ghost" size="sm" onclick={cancel} disabled={working}>
							Cancel
						</Button>
					</div>
				</div>
			</form>
		{:else}
			<Button
				variant="outline"
				size="sm"
				class="gap-2"
				onclick={() => (phase = 'password')}
				disabled={!userSecret}
			>
				{#if hasRecoveryKey}
					<IconRefresh class="size-4" />
					Regenerate Recovery Key
				{:else}
					<IconKey class="size-4" />
					Generate Recovery Key
				{/if}
			</Button>
			{#if !userSecret}
				<p class="text-xs text-muted-foreground">
					Encryption keys are not configured for this account - recovery is unavailable.
				</p>
			{/if}
		{/if}
	</Card.Content>
</Card.Root>
