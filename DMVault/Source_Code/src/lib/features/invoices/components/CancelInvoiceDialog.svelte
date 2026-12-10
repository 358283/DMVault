<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { getInvoiceDisplayNumber, type Invoice } from '../types';

	interface Props {
		open: boolean;
		invoice: Invoice;
	}

	let { open = $bindable(false), invoice }: Props = $props();

	let submitting = $state(false);
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Cancel Invoice</Dialog.Title>
			<Dialog.Description>
				Cancel invoice <span class="font-mono font-medium">{getInvoiceDisplayNumber(invoice)}</span
				>? This marks it as Cancelled and it will no longer be collectible. This cannot be undone.
			</Dialog.Description>
		</Dialog.Header>

		<form
			method="POST"
			action="?/cancelInvoice"
			use:enhance={() => {
				submitting = true;
				return async ({ result }) => {
					submitting = false;
					if (result.type === 'failure') {
						toast.error((result.data as { message?: string })?.message ?? 'Failed to cancel.');
						return;
					}
					toast.success('Invoice cancelled.');
					open = false;
					await invalidate('db:invoice-detail');
				};
			}}
		>
			<input type="hidden" name="invoice_id" value={invoice.invoice_id} />
			<Dialog.Footer>
				<Button
					variant="outline"
					type="button"
					onclick={() => (open = false)}
					disabled={submitting}
				>
					Keep Invoice
				</Button>
				<Button variant="destructive" type="submit" disabled={submitting}>
					{submitting ? 'Cancelling…' : 'Cancel Invoice'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
