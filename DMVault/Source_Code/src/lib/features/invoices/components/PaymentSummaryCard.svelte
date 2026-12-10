<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { formatCurrency } from '$lib/utils/formatter';
	import { getInvoiceBalance } from '../types';
	import type { Invoice } from '../types';

	interface Props {
		invoice: Invoice;
	}

	let { invoice }: Props = $props();

	const balance = $derived(getInvoiceBalance(invoice));
	const progress = $derived(
		invoice.total_amount > 0
			? Math.min(((invoice.amount_paid + invoice.ewt_amount) / invoice.total_amount) * 100, 100)
			: 0
	);
</script>

<Card.Root>
	<Card.Header>
		<Card.Title class="text-sm font-semibold tracking-widest text-muted-foreground uppercase">
			Payment Summary
		</Card.Title>
	</Card.Header>
	<Card.Content class="space-y-3">
		<div class="flex justify-between text-sm">
			<span class="text-muted-foreground">Total</span>
			<span class="font-medium">{formatCurrency(invoice.total_amount)}</span>
		</div>
		<div class="flex justify-between text-sm">
			<span class="text-muted-foreground">Paid</span>
			<span class="text-emerald-600 dark:text-emerald-400"
				>{formatCurrency(invoice.amount_paid)}</span
			>
		</div>
		{#if invoice.ewt_amount > 0}
			<div class="flex justify-between text-sm">
				<span class="text-muted-foreground">EWT Deducted</span>
				<span class="text-amber-600 dark:text-amber-400">{formatCurrency(invoice.ewt_amount)}</span>
			</div>
		{/if}
		<Separator />
		<div class="flex justify-between font-bold">
			<span>Balance</span>
			<span class={balance > 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}>
				{formatCurrency(balance)}
			</span>
		</div>

		<div class="h-2 w-full overflow-hidden rounded-full bg-muted">
			<div
				class="h-full rounded-full bg-emerald-500 transition-all duration-500"
				style="width: {progress}%"
			></div>
		</div>
		<p class="text-center text-xs text-muted-foreground">{progress.toFixed(0)}% collected</p>
	</Card.Content>
</Card.Root>
