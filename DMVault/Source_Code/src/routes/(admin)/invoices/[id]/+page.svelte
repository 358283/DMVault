<script lang="ts">
	import type { PageProps } from './$types';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconArrowLeft, IconCash, IconCircleX, IconSend } from '@tabler/icons-svelte';
	import InvoiceStatusBadge from '$lib/features/invoices/components/InvoiceStatusBadge.svelte';
	import AgingAlertBadge from '$lib/features/invoices/components/AgingAlertBadge.svelte';
	import InvoicePreviewCard from '$lib/features/invoices/components/InvoicePreviewCard.svelte';
	import PaymentSummaryCard from '$lib/features/invoices/components/PaymentSummaryCard.svelte';
	import PaymentHistoryCard from '$lib/features/invoices/components/PaymentHistoryCard.svelte';
	import RecordPaymentDialog from '$lib/features/invoices/components/RecordPaymentDialog.svelte';
	import CancelInvoiceDialog from '$lib/features/invoices/components/CancelInvoiceDialog.svelte';
	import ProofLightbox from '$lib/features/invoices/components/ProofLightbox.svelte';
	import InvoiceActivityCard from '$lib/features/invoices/components/InvoiceActivityCard.svelte';
	import {
		getAgingAlertDays,
		getInvoiceBalance,
		getInvoiceDisplayNumber
	} from '$lib/features/invoices/types';
	import { formatDate } from '$lib/utils/formatter';
	import { InvoiceDetailPageState } from './page.svelte';

	let { data }: PageProps = $props();

	const invoice = $derived(data.invoice);
	// The invoice id is stable for the lifetime of this page - capture once.
	const pageState = new InvoiceDetailPageState(untrack(() => data.invoice));

	const displayNumber = $derived(getInvoiceDisplayNumber(invoice));
	const balance = $derived(getInvoiceBalance(invoice));
	const agingAlertDays = $derived(getAgingAlertDays(invoice));
	// Terminal statuses hide every action - nothing left to do on the invoice.
	const actionsHidden = $derived(
		invoice.status === 'Paid' || invoice.status === 'Cancelled' || invoice.status === 'Void'
	);
</script>

<div class="mx-auto w-full max-w-7xl space-y-6">
	<!-- Header -->
	<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
		<div class="flex items-center gap-3">
			<Button variant="outline" size="icon" onclick={() => goto('/invoices')}>
				<IconArrowLeft class="size-4" />
			</Button>
			<div>
				<div class="flex flex-wrap items-center gap-2">
					<h1 class="font-mono text-lg font-bold">{displayNumber ?? 'N/A'}</h1>
					<InvoiceStatusBadge status={invoice.status} />
					<AgingAlertBadge days={agingAlertDays} />
				</div>
				<p class="text-sm text-muted-foreground">
					Issued {formatDate(invoice.issue_date)}
					{#if invoice.due_date}
						· Due {formatDate(invoice.due_date)}
					{/if}
				</p>
			</div>
		</div>

		{#if !actionsHidden}
			<div class="flex items-center gap-2">
				{#if invoice.status === 'Draft'}
					<Button
						variant="outline"
						size="sm"
						class="gap-2"
						onclick={() => pageState.sendInvoice()}
						disabled={pageState.actionLoading || !data.canEdit}
					>
						<IconSend class="size-4" />
						Mark as Sent
					</Button>
				{:else}
					<Button
						variant="outline"
						size="sm"
						class="gap-2"
						onclick={() => (pageState.paymentDialogOpen = true)}
						disabled={pageState.actionLoading || !data.canEdit}
					>
						<IconCash class="size-4" />
						Record Payment
					</Button>
				{/if}
				<Button
					variant="outline"
					size="sm"
					class="gap-2 text-destructive hover:text-destructive"
					onclick={() => (pageState.cancelDialogOpen = true)}
					disabled={pageState.actionLoading || !data.canEdit}
				>
					<IconCircleX class="size-4" />
					Cancel
				</Button>
			</div>
		{/if}
	</div>

	<div class="flex flex-col gap-6 xl:flex-row xl:items-start">
		<!-- Left: invoice document + activity timeline -->
		<div class="min-w-0 flex-1 space-y-6">
			<InvoicePreviewCard {invoice} lineItems={data.lineItems} company={data.companySettings} />
			<InvoiceActivityCard activity={data.activity} />
		</div>

		<!-- Right: sticky payment rail -->
		<div class="w-full shrink-0 xl:w-80">
			<div class="sticky top-22 space-y-4">
				<PaymentSummaryCard {invoice} />
				<PaymentHistoryCard
					payments={data.payments}
					onViewProof={(p) => pageState.openProofLightbox(p)}
				/>
			</div>
		</div>
	</div>
</div>

<RecordPaymentDialog
	bind:open={pageState.paymentDialogOpen}
	invoiceNumber={displayNumber}
	issueDate={invoice.issue_date}
	{balance}
	submitting={pageState.actionLoading}
	onSubmit={(values) => pageState.recordPayment(values)}
/>

<CancelInvoiceDialog bind:open={pageState.cancelDialogOpen} {invoice} />

<ProofLightbox
	bind:open={pageState.lightboxOpen}
	path={pageState.lightboxPath}
	receiptNumber={pageState.lightboxReceipt}
/>
