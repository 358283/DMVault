<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import TinInput from '$lib/shared/components/TinInput.svelte';
	import type { InvoiceClientOption } from '../create';

	/**
	 * Inline TIN editor for the New Invoice page. Lets staff complete a
	 * client's BIR TIN without navigating away - the invoice draft (and all
	 * line items) stay exactly as they were.
	 */
	interface Props {
		open: boolean;
		client: InvoiceClientOption | null;
		onClose: () => void;
		/** Called with the saved TIN so the parent can update its local copy. */
		onSaved: (clientId: string, tin: string) => void;
	}

	let { open = $bindable(false), client, onClose, onSaved }: Props = $props();

	let tin = $state('');
	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);

	const displayName = $derived(client ? getClientDisplayName(client) : '');
	const canSave = $derived(tin.trim().length > 0);

	// Seed the input with the client's current TIN each time the dialog opens.
	$effect(() => {
		if (open) {
			tin = client?.tin ?? '';
			errorMessage = null;
		}
	});

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) onClose();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<form
			method="POST"
			action="?/updateClientTin"
			use:enhance={() => {
				submitting = true;
				errorMessage = null;
				return async ({ result }) => {
					submitting = false;
					if (result.type === 'success') {
						const savedTin = (result.data as { tin?: string } | undefined)?.tin ?? tin.trim();
						toast.success('TIN saved', {
							description: `${displayName} now has a TIN on file.`
						});
						if (client) onSaved(client.client_id, savedTin);
						handleOpenChange(false);
					} else if (result.type === 'failure') {
						errorMessage =
							(result.data as { message?: string } | undefined)?.message ??
							'Failed to save the TIN.';
					} else {
						errorMessage = 'An unexpected error occurred.';
					}
				};
			}}
		>
			<input type="hidden" name="client_id" value={client?.client_id ?? ''} />

			<Dialog.Header>
				<Dialog.Title>Add Client TIN</Dialog.Title>
				<Dialog.Description>
					BIR requires the buyer's TIN on invoices of ₱500 or more. This updates
					<strong>{displayName}</strong>'s client profile directly.
				</Dialog.Description>
			</Dialog.Header>

			<div class="mt-2 flex flex-col gap-2">
				<Label for="tin-input">Tax Identification Number (TIN)</Label>
				<TinInput
					id="tin-input"
					name="tin"
					bind:value={tin}
					placeholder="e.g., 123-456-789-000"
					disabled={submitting}
				/>
				<p class="text-xs text-muted-foreground">
					Auto-formatted as you type. Saved to the client profile, visible on all future invoices
					for this client.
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
				<Button type="submit" disabled={submitting || !canSave}>
					{#if submitting}
						<Spinner data-icon="inline-start" /> Saving…
					{:else}
						Save TIN
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
