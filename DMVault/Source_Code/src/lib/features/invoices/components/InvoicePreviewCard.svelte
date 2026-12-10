<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Table from '$lib/shadcn/components/ui/table';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { formatCurrency, formatDate } from '$lib/utils/formatter';
	import { getInvoiceClientName, getInvoiceDisplayNumber } from '../types';
	import type { CompanySettings, Invoice, InvoiceLineItem } from '../types';

	interface Props {
		invoice: Invoice;
		lineItems: InvoiceLineItem[];
		company: CompanySettings | null;
	}

	let { invoice, lineItems, company }: Props = $props();

	const client = $derived(invoice.client_profiles);
</script>

<!-- BIR-style sales invoice document preview (ported from the legacy page) -->
<Card.Root class="overflow-hidden">
	<Card.Content class="p-6 sm:p-8">
		<!-- Company Header -->
		{#if company}
			<div class="mb-6 border-b pb-4 text-center">
				<h2 class="text-xl font-bold">{company.company_name}</h2>
				<p class="text-sm text-muted-foreground">{company.registered_address}</p>
				{#if company.tin}
					<p class="text-sm text-muted-foreground">TIN: {company.tin}</p>
				{/if}
				{#if company.contact_info}
					<p class="text-sm text-muted-foreground">{company.contact_info}</p>
				{/if}
			</div>
		{/if}

		<div class="mb-6 flex items-start justify-between">
			<div>
				<p class="mb-1 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
					Sales Invoice
				</p>
				<p class="font-mono text-2xl font-bold">{getInvoiceDisplayNumber(invoice) ?? 'N/A'}</p>
			</div>
			<div class="text-right text-sm">
				<p><span class="text-muted-foreground">Date:</span> {formatDate(invoice.issue_date)}</p>
				{#if invoice.due_date}
					<p><span class="text-muted-foreground">Due:</span> {formatDate(invoice.due_date)}</p>
				{/if}
			</div>
		</div>

		<!-- Sold To -->
		<div class="mb-6 rounded-md bg-muted/50 p-4">
			<p class="mb-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
				Sold To
			</p>
			<p class="font-medium">{getInvoiceClientName(invoice)}</p>
			{#if client?.registered_address}
				<p class="text-sm text-muted-foreground">{client.registered_address}</p>
			{/if}
			{#if client?.tin}
				<p class="text-sm text-muted-foreground">TIN: {client.tin}</p>
			{/if}
			{#if client?.business_style}
				<p class="text-sm text-muted-foreground">Business Style: {client.business_style}</p>
			{/if}
		</div>

		<!-- Application -->
		{#if invoice.ip_applications}
			<div class="mb-6 text-sm">
				<span class="text-muted-foreground">Application:</span>
				<span class="font-medium">{invoice.ip_applications.title_of_invention}</span>
				{#if invoice.ip_applications.application_number}
					<span class="text-muted-foreground">({invoice.ip_applications.application_number})</span>
				{/if}
			</div>
		{/if}

		<!-- Line Items -->
		<div class="mb-6 overflow-x-auto rounded-md border">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-muted/30">
						<Table.Head>Description</Table.Head>
						<Table.Head class="w-16 text-center">Qty</Table.Head>
						<Table.Head class="w-28 text-right">Unit Cost</Table.Head>
						<Table.Head class="w-28 text-right">Amount</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each lineItems as item (item.line_item_id)}
						<Table.Row>
							<Table.Cell>
								{item.description}
								<Badge variant="outline" class="ml-2 text-[10px]">
									{item.is_vatable ? 'VAT' : 'Exempt'}
								</Badge>
							</Table.Cell>
							<Table.Cell class="text-center">{item.quantity}</Table.Cell>
							<Table.Cell class="text-right">{formatCurrency(item.unit_cost)}</Table.Cell>
							<Table.Cell class="text-right font-medium"
								>{formatCurrency(item.total_amount)}</Table.Cell
							>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>

		<!-- VAT Summary -->
		<div class="flex justify-end">
			<div class="w-72 space-y-2 text-sm">
				<div class="flex justify-between">
					<span class="text-muted-foreground">Vatable Sales</span>
					<span>{formatCurrency(invoice.vatable_sales)}</span>
				</div>
				<div class="flex justify-between">
					<span class="text-muted-foreground">VAT Amount (12%)</span>
					<span>{formatCurrency(invoice.vat_amount)}</span>
				</div>
				<div class="flex justify-between">
					<span class="text-muted-foreground">VAT-Exempt Sales</span>
					<span>{formatCurrency(invoice.vat_exempt_sales)}</span>
				</div>
				<div class="flex justify-between">
					<span class="text-muted-foreground">Zero-Rated Sales</span>
					<span>{formatCurrency(invoice.zero_rated_sales)}</span>
				</div>
				<Separator />
				<div class="flex justify-between text-base font-bold">
					<span>Total</span>
					<span>{formatCurrency(invoice.total_amount)}</span>
				</div>
			</div>
		</div>

		<!-- BIR Footer -->
		{#if company?.atp_number || company?.printer_name}
			<div class="mt-8 border-t pt-4 text-xs text-muted-foreground">
				{#if company.printer_name}
					<p>
						Printer: {company.printer_name}
						{company.printer_tin ? `(TIN: ${company.printer_tin})` : ''}
					</p>
				{/if}
				{#if company.atp_number}
					<p>
						ATP No.: {company.atp_number}
						{company.atp_date_issued ? `(Issued: ${formatDate(company.atp_date_issued)})` : ''}
					</p>
				{/if}
			</div>
		{/if}

		{#if invoice.notes}
			<div class="mt-6 rounded-md bg-muted/30 p-3 text-sm">
				<p class="mb-1 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
					Notes
				</p>
				<p class="whitespace-pre-wrap text-muted-foreground">{invoice.notes}</p>
			</div>
		{/if}
	</Card.Content>
</Card.Root>
