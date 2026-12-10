<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import InvoiceStatusBadge from './InvoiceStatusBadge.svelte';
	import { formatCurrency, formatDate } from '$lib/utils/formatter';
	import {
		getDaysOverdue,
		getInvoiceBalance,
		getInvoiceClientName,
		getInvoiceDisplayNumber,
		isReceivable
	} from '../types';
	import { cn } from '$lib/shadcn/utils.js';
	import type { Invoice } from '../types';

	interface Props {
		invoice: Invoice;
		onQuickView: (invoice: Invoice) => void;
	}

	let { invoice, onQuickView }: Props = $props();

	const displayNumber = $derived(getInvoiceDisplayNumber(invoice));
	const clientName = $derived(getInvoiceClientName(invoice));
	const balance = $derived(getInvoiceBalance(invoice));
	const daysOverdue = $derived(getDaysOverdue(invoice));
	const overdue = $derived(isReceivable(invoice) && daysOverdue > 0);
</script>

<Table.Row
	class="cursor-pointer transition-colors"
	tabindex={0}
	onclick={() => onQuickView(invoice)}
	onkeydown={(e: KeyboardEvent) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			onQuickView(invoice);
		}
	}}
>
	<Table.Cell class="font-mono text-xs font-medium whitespace-nowrap">
		{displayNumber ?? 'N/A'}
	</Table.Cell>
	<Table.Cell class="max-w-48 truncate whitespace-nowrap">{clientName}</Table.Cell>
	<Table.Cell class="max-w-56 truncate text-muted-foreground">
		{invoice.ip_applications?.title_of_invention ?? 'N/A'}
	</Table.Cell>
	<Table.Cell class="whitespace-nowrap text-muted-foreground">
		{formatDate(invoice.issue_date)}
	</Table.Cell>
	<Table.Cell
		class={cn(
			'whitespace-nowrap',
			overdue ? 'font-medium text-destructive' : 'text-muted-foreground'
		)}
	>
		{formatDate(invoice.due_date)}
		{#if overdue}
			<span class="ml-1 text-xs">({daysOverdue}d over)</span>
		{/if}
	</Table.Cell>
	<Table.Cell class="text-right whitespace-nowrap"
		>{formatCurrency(invoice.total_amount)}</Table.Cell
	>
	<Table.Cell class="text-right font-medium whitespace-nowrap">{formatCurrency(balance)}</Table.Cell
	>
	<Table.Cell><InvoiceStatusBadge status={invoice.status} /></Table.Cell>
</Table.Row>
