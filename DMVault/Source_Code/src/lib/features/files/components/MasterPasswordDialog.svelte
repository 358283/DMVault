<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconLock } from '@tabler/icons-svelte';
	import { unlockVaultWithPassword } from '../crypto/vault';

	interface Props {
		open: boolean;
		onUnlocked: () => void;
		onCancel: () => void;
		onSetupKeys?: () => void;
	}

	let { open = $bindable(false), onUnlocked, onCancel, onSetupKeys }: Props = $props();

	let password = $state('');
	let unlocking = $state(false);
	let errorMessage = $state<string | null>(null);

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) {
			password = '';
			errorMessage = null;
			onCancel();
		}
	}

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!password || unlocking) return;
		unlocking = true;
		errorMessage = null;
		// Argon2id (64 MB × 3) runs inside WASM - expect ~1s
		const result = await unlockVaultWithPassword(password);
		unlocking = false;
		if (result.success) {
			password = '';
			onUnlocked();
		} else {
			errorMessage = result.error ?? 'Failed to unlock the vault.';
		}
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconLock class="size-5" />
				Unlock Encryption Vault
			</Dialog.Title>
			<Dialog.Description>
				Enter your encryption vault password to decrypt files on this device. The password never
				leaves your browser - it only derives the key that unwraps your private key.
			</Dialog.Description>
		</Dialog.Header>

		<form onsubmit={submit} class="mt-2 space-y-4">
			<div class="space-y-2">
				<Label for="master-password">Encryption Vault Password</Label>
				<Input
					id="master-password"
					type="password"
					bind:value={password}
					disabled={unlocking}
					autocomplete="current-password"
					required
				/>
			</div>

			{#if errorMessage}
				<div class="space-y-2">
					<p class="text-sm text-destructive">{errorMessage}</p>
					{#if errorMessage.includes('No encryption keys found') && onSetupKeys}
						<Button
							type="button"
							variant="secondary"
							size="sm"
							class="w-full"
							onclick={() => {
								handleOpenChange(false);
								onSetupKeys?.();
							}}
						>
							Set Up Encryption Keys Now
						</Button>
					{/if}
				</div>
			{/if}

			<Dialog.Footer>
				<Button
					type="button"
					variant="outline"
					onclick={() => handleOpenChange(false)}
					disabled={unlocking}
				>
					Cancel
				</Button>
				<Button type="submit" disabled={unlocking || !password}>
					{#if unlocking}
						<Spinner data-icon="inline-start" /> Unlocking…
					{:else}
						Unlock Vault
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
