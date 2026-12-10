<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { toast } from 'svelte-sonner';
	import { formatCurrency, formatDate } from '$lib/utils/formatter';
	import { fileNotAllowedError } from '$lib/features/files/vault';
	import {
		EWT_RATES,
		PAYMENT_METHODS,
		PROOF_FILE_ACCEPT,
		computeEwtAmount,
		isAllowedProofFileMetadata,
		type PaymentMethod
	} from '../payments';

	/** Everything the parent needs to persist a payment (proof file included). */
	export interface PaymentFormValues {
		amount: number;
		receipt_number: string;
		payment_date: string;
		payment_method: PaymentMethod;
		ewt_rate: number | null;
		notes: string;
		proofFile: File | null;
	}

	interface Props {
		open: boolean;
		invoiceNumber: string | null;
		issueDate: string;
		balance: number;
		submitting: boolean;
		onSubmit: (values: PaymentFormValues) => void;
	}

	let {
		open = $bindable(false),
		invoiceNumber,
		issueDate,
		balance,
		submitting,
		onSubmit
	}: Props = $props();

	let amount = $state(0);
	let receiptNumber = $state('');
	let paymentDate = $state('');
	let method = $state<PaymentMethod>('Cash');
	let ewtRate = $state('0');
	let notes = $state('');
	let proofFile = $state<File | null>(null);
	let fileInputEl = $state<HTMLInputElement | null>(null);

	const ewtAmount = $derived(computeEwtAmount(amount, Number(ewtRate)));

	// Payment date must be on or after the invoice issue date.
	const paymentDateInvalid = $derived(
		issueDate !== '' && paymentDate !== '' && paymentDate < issueDate
	);

	// (Re)seed the form every time the dialog opens - stale values from a
	// previous payment must never leak into the next one.
	$effect(() => {
		if (open) {
			amount = balance > 0 ? balance : 0;
			receiptNumber = '';
			paymentDate =
				issueDate > new Date().toISOString().split('T')[0]
					? issueDate
					: new Date().toISOString().split('T')[0];
			method = 'Cash';
			ewtRate = '0';
			notes = '';
			proofFile = null;
			if (fileInputEl) fileInputEl.value = '';
		}
	});

	function handleProofChange(e: Event & { currentTarget: HTMLInputElement }) {
		const selected = e.currentTarget.files?.[0] ?? null;
		if (selected && !isAllowedProofFileMetadata(selected)) {
			e.currentTarget.value = '';
			proofFile = null;
			toast.error(fileNotAllowedError(selected.name));
			return;
		}
		proofFile = selected;
	}

	function handleSubmit() {
		onSubmit({
			amount,
			receipt_number: receiptNumber,
			payment_date: paymentDate,
			payment_method: method,
			ewt_rate: Number(ewtRate) || null,
			notes,
			proofFile
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Record Payment</Dialog.Title>
			<Dialog.Description>
				Record a payment against invoice {invoiceNumber ?? ''}. Balance: {formatCurrency(balance)}
			</Dialog.Description>
		</Dialog.Header>

		<div class="space-y-4 py-4">
			<div class="space-y-1.5">
				<Label for="payment-amount">Amount (₱)</Label>
				<Input id="payment-amount" type="number" min="0" step="0.01" bind:value={amount} />
			</div>

			<div class="space-y-1.5">
				<Label for="payment-date">Payment Date</Label>
				<Input id="payment-date" type="date" min={issueDate} bind:value={paymentDate} />
				{#if paymentDateInvalid}
					<p class="text-xs text-destructive">
						Payment date cannot be before the invoice issue date ({formatDate(issueDate)}).
					</p>
				{/if}
			</div>

			<div class="space-y-1.5">
				<Label for="receipt-number">Receipt #</Label>
				<Input
					id="receipt-number"
					placeholder="e.g. the official receipt or portal reference number"
					maxlength={100}
					bind:value={receiptNumber}
				/>
				<p class="text-xs text-muted-foreground">
					The official receipt number issued for this payment.
				</p>
			</div>

			<div class="space-y-1.5">
				<Label for="payment-method">Payment Method</Label>
				<Select.Root type="single" bind:value={method}>
					<Select.Trigger id="payment-method" class="w-full">{method}</Select.Trigger>
					<Select.Content>
						{#each PAYMENT_METHODS as option (option)}
							<Select.Item value={option}>{option}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>

			<div class="space-y-1.5">
				<Label for="ewt-rate">Withholding Tax (EWT)</Label>
				<Select.Root type="single" bind:value={ewtRate}>
					<Select.Trigger id="ewt-rate" class="w-full">
						{EWT_RATES.find((r) => r.value === Number(ewtRate))?.label ?? 'None'}
					</Select.Trigger>
					<Select.Content>
						{#each EWT_RATES as rate (rate.value)}
							<Select.Item value={String(rate.value)}>{rate.label}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
				{#if ewtAmount > 0}
					<p class="text-xs text-amber-600 dark:text-amber-400">
						EWT Amount: {formatCurrency(ewtAmount)}
					</p>
				{/if}
			</div>

			<div class="space-y-1.5">
				<Label for="payment-notes">Notes (Optional)</Label>
				<Textarea id="payment-notes" rows={2} bind:value={notes} />
			</div>

			<div class="space-y-1.5">
				<Label for="payment-proof">Proof of Transaction (Optional)</Label>
				<Input
					id="payment-proof"
					type="file"
					accept={PROOF_FILE_ACCEPT}
					bind:ref={fileInputEl}
					onchange={handleProofChange}
				/>
			</div>
		</div>

		<Dialog.Footer>
			<Button variant="outline" onclick={() => (open = false)} disabled={submitting}>Cancel</Button>
			<Button onclick={handleSubmit} disabled={submitting || amount <= 0 || paymentDateInvalid}>
				{submitting ? 'Recording…' : 'Record Payment'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
