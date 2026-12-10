<script lang="ts">
	import { formatCurrency } from '$lib/utils/formatter';
	import { IconAlertTriangle, IconReceipt, IconSend, IconTrendingUp } from '@tabler/icons-svelte';
	import type { InvoiceStats } from '../types';

	interface Props {
		stats: InvoiceStats;
		/** e.g. "August 2026" - label under the Revenue card. */
		monthLabel: string;
	}

	let { stats, monthLabel }: Props = $props();

	const overdue = $derived(stats.overdueCount > 0);
</script>

<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
	<!-- Total Outstanding -->
	<div class="rounded-xl border border-border/60 bg-card p-5 shadow-xs">
		<div class="flex items-start justify-between">
			<span class="text-sm font-medium text-muted-foreground">Total Outstanding</span>
			<div
				class="flex size-9 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary"
			>
				<IconReceipt class="size-4.5" />
			</div>
		</div>
		<div class="mt-4">
			<span class="text-2xl font-extrabold tracking-tight text-foreground">
				{formatCurrency(stats.totalOutstanding)}
			</span>
			<p class="mt-1 text-xs font-medium text-muted-foreground">Unpaid invoice balance</p>
		</div>
	</div>

	<!-- Revenue This Month -->
	<div class="rounded-xl border border-border/60 bg-card p-5 shadow-xs">
		<div class="flex items-start justify-between">
			<span class="text-sm font-medium text-muted-foreground">Revenue This Month</span>
			<div
				class="flex size-9 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
			>
				<IconTrendingUp class="size-4.5" />
			</div>
		</div>
		<div class="mt-4">
			<span class="text-2xl font-extrabold tracking-tight text-foreground">
				{formatCurrency(stats.revenueThisMonth)}
			</span>
			<p class="mt-1 text-xs font-medium text-muted-foreground">{monthLabel}</p>
		</div>
	</div>

	<!-- Invoices Sent -->
	<div class="rounded-xl border border-border/60 bg-card p-5 shadow-xs">
		<div class="flex items-start justify-between">
			<span class="text-sm font-medium text-muted-foreground">Invoices Sent</span>
			<div
				class="flex size-9 items-center justify-center rounded-lg border border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400"
			>
				<IconSend class="size-4.5" />
			</div>
		</div>
		<div class="mt-4">
			<span class="text-2xl font-extrabold tracking-tight text-foreground">
				{stats.invoicesSentThisMonth}
			</span>
			<p class="mt-1 text-xs font-medium text-muted-foreground">Issued this month</p>
		</div>
	</div>

	<!-- Overdue -->
	<div class="rounded-xl border border-border/60 bg-card p-5 shadow-xs">
		<div class="flex items-start justify-between">
			<span class="text-sm font-medium text-muted-foreground">Overdue</span>
			<div
				class="flex size-9 items-center justify-center rounded-lg border {overdue
					? 'border-destructive/20 bg-destructive/10 text-destructive'
					: 'border-border/40 bg-muted/40 text-muted-foreground'}"
			>
				<IconAlertTriangle class="size-4.5" />
			</div>
		</div>
		<div class="mt-4">
			<span
				class="text-2xl font-extrabold tracking-tight {overdue
					? 'text-destructive'
					: 'text-foreground'}"
			>
				{stats.overdueCount}
			</span>
			<p class="mt-1 text-xs font-medium text-muted-foreground">
				{overdue ? 'Requires attention' : 'All invoices current'}
			</p>
		</div>
	</div>
</div>
