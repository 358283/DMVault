<script lang="ts">
	import * as Sheet from '$lib/shadcn/components/ui/sheet';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import InvoiceStatusBadge from './InvoiceStatusBadge.svelte';
	import { formatCurrency, formatDate } from '$lib/utils/formatter';
	import { cn } from '$lib/shadcn/utils.js';
	import { IconArrowRight } from '@tabler/icons-svelte';
	import {
		AGING_BUCKET_LABELS,
		getAgingBucket,
		getDaysOverdue,
		getInvoiceBalance,
		getInvoiceClientName,
		getInvoiceDisplayNumber,
		isReceivable
	} from '../types';
	import type { Invoice } from '../types';

	interface Props {
		data: Invoice | null;
		sheetOpen: boolean;
	}

	let { data, sheetOpen = $bindable(false) }: Props = $props();

	const balance = $derived(data ? getInvoiceBalance(data) : 0);
	const receivable = $derived(data ? isReceivable(data) : false);
	const daysOverdue = $derived(data ? getDaysOverdue(data) : 0);
	const agingLabel = $derived(data ? AGING_BUCKET_LABELS[getAgingBucket(data)] : '');
</script>

<Sheet.Root bind:open={sheetOpen}>
	<Sheet.Content side="right" class="overflow-y-auto">
		{#if data === null}
			<Sheet.Header>
				<Sheet.Title class="sr-only">Invoice Details</Sheet.Title>
			</Sheet.Header>
			<div class="flex h-full items-center justify-center">
				<p class="text-muted-foreground">No Data</p>
			</div>
		{:else}
			<Sheet.Header>
				<div class="flex flex-col gap-1.5">
					<Sheet.Title>Invoice Details</Sheet.Title>
					<Sheet.Description class="flex items-center gap-2">
						<InvoiceStatusBadge status={data.status} />
						<span class="font-mono text-xs"
							>{getInvoiceDisplayNumber(data) ?? 'No invoice number'}</span
						>
					</Sheet.Description>
				</div>
			</Sheet.Header>

			<div class="flex flex-col gap-6 px-4 pb-8">
				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Client
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Name</dt>
							<dd class="font-medium">{getInvoiceClientName(data)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Category</dt>
							<dd class="font-medium">
								{data.client_profiles
									? data.client_profiles.is_individual
										? 'Individual'
										: 'Corporate'
									: 'N/A'}
							</dd>
						</div>
						<div class="sm:col-span-2">
							<dt class="text-muted-foreground">Email</dt>
							<dd class="font-medium">{data.client_profiles?.email ?? 'N/A'}</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Application
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div class="sm:col-span-2">
							<dt class="text-muted-foreground">Title of Invention</dt>
							<dd class="font-medium">{data.ip_applications?.title_of_invention ?? 'N/A'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Application Number</dt>
							<dd class="font-medium">{data.ip_applications?.application_number ?? 'N/A'}</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Financial Breakdown
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Vatable Sales</dt>
							<dd class="font-medium">{formatCurrency(data.vatable_sales)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">VAT Amount</dt>
							<dd class="font-medium">{formatCurrency(data.vat_amount)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">VAT-Exempt Sales</dt>
							<dd class="font-medium">{formatCurrency(data.vat_exempt_sales)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Zero-Rated Sales</dt>
							<dd class="font-medium">{formatCurrency(data.zero_rated_sales)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Total Amount</dt>
							<dd class="font-semibold">{formatCurrency(data.total_amount)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Less: EWT (Withholding)</dt>
							<dd class="font-medium">-{formatCurrency(data.ewt_amount)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Amount Paid</dt>
							<dd class="font-medium">{formatCurrency(data.amount_paid)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Balance Due</dt>
							<dd
								class={cn(
									'font-semibold',
									receivable && balance > 0 ? 'text-destructive' : 'text-foreground'
								)}
							>
								{formatCurrency(balance)}
							</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Dates
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Issue Date</dt>
							<dd class="font-medium">{formatDate(data.issue_date)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Due Date</dt>
							<dd class="font-medium">{formatDate(data.due_date)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Aging</dt>
							<dd class="font-medium">
								{#if receivable}
									{agingLabel}
									{#if daysOverdue > 0}
										<span class="text-destructive">({daysOverdue}d overdue)</span>
									{/if}
								{:else}
									Settled
								{/if}
							</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Date Created</dt>
							<dd class="font-medium">{formatDate(data.created_at)}</dd>
						</div>
					</dl>
				</section>

				{#if data.notes}
					<Separator />
					<section>
						<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
							Notes
						</h3>
						<p class="text-sm whitespace-pre-wrap text-muted-foreground">{data.notes}</p>
					</section>
				{/if}

				<Separator />

				<Button
					variant="outline"
					size="sm"
					href="/invoices/{data.invoice_id}"
					class="w-full gap-2 text-xs font-medium"
				>
					Open Full Invoice
					<IconArrowRight class="size-3.5" />
				</Button>
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
