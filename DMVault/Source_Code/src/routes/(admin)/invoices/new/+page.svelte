<script lang="ts">
	import type { PageProps } from './$types';
	import { NewInvoicePageState } from './page.svelte';
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import ClientCombobox from '$lib/features/invoices/components/ClientCombobox.svelte';
	import ApplicationCombobox from '$lib/features/invoices/components/ApplicationCombobox.svelte';
	import LineItemsTable from '$lib/features/invoices/components/LineItemsTable.svelte';
	import ClientTinDialog from '$lib/features/invoices/components/ClientTinDialog.svelte';
	import InvoiceDraftDialog from '$lib/features/invoices/components/InvoiceDraftDialog.svelte';
	import VatSummaryCard from '$lib/features/invoices/components/VatSummaryCard.svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { hasPermission } from '$lib/constants/permissions';
	import { formatRelativeTime } from '$lib/utils/formatter';
	import { IconAlertTriangle, IconArrowLeft, IconCloudCheck } from '@tabler/icons-svelte';

	let { data }: PageProps = $props();

	const form = new NewInvoicePageState(
		untrack(() => data.userId),
		untrack(() => data.clients),
		untrack(() => data.applications)
	);

	const canEditClients = $derived(hasPermission(data.permissions ?? [], 'clients.edit'));

	onMount(() => {
		form.initDraft();
	});

	// Background auto-save: any field change schedules a debounced persist.
	$effect(() => {
		void [
			form.clientId,
			form.applicationId,
			form.invoiceNumber,
			form.issueDate,
			form.dueDate,
			form.notes,
			form.lineItems
		];
		form.scheduleSave();
	});

	// Ticking "saved … ago" label.
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 15_000);
		return () => clearInterval(timer);
	});
	const savedLabel = $derived.by(() => {
		void now;
		if (!form.lastSavedAt) return null;
		const seconds = Math.floor((Date.now() - new Date(form.lastSavedAt).getTime()) / 1000);
		return seconds < 15
			? 'Draft saved just now'
			: `Draft saved ${formatRelativeTime(form.lastSavedAt)}`;
	});
</script>

<div class="flex flex-col gap-4">
	<!-- Header -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div class="flex items-center gap-3">
			<Button variant="outline" size="icon" href="/invoices" aria-label="Back to invoices">
				<IconArrowLeft class="size-4" />
			</Button>
			<div class="flex flex-col gap-1">
				<h2 class="font-heading text-2xl font-bold tracking-tight">New Invoice</h2>
				<p class="text-sm text-muted-foreground">Create a BIR-compliant invoice draft.</p>
			</div>
		</div>
		{#if savedLabel}
			<div
				class="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-muted-foreground"
			>
				<IconCloudCheck class="size-3.5 text-primary" />
				<span aria-live="polite">{savedLabel}</span>
			</div>
		{/if}
	</div>

	<form
		method="POST"
		action="?/createInvoice"
		use:enhance={({ cancel }) => {
			form.attemptedSubmit = true;
			if (form.validationMessage) {
				cancel();
				toast.error(form.validationMessage);
				return;
			}
			form.submitting = true;
			return async ({ result }) => {
				form.submitting = false;
				if (result.type === 'success') {
					const created = result.data as { invoiceId?: string; invoiceNumber?: string } | undefined;
					toast.success(
						created?.invoiceNumber
							? `Invoice ${created.invoiceNumber} created as draft.`
							: 'Invoice created.'
					);
					form.clearDraft();
					// Land on the new invoice's detail page (falls back to the list).
					await goto(created?.invoiceId ? `/invoices/${created.invoiceId}` : '/invoices');
				} else if (result.type === 'failure') {
					toast.error(
						(result.data as { message?: string } | undefined)?.message ??
							'Failed to create invoice.'
					);
				} else {
					toast.error('An unexpected error occurred.');
				}
			};
		}}
	>
		<input type="hidden" name="payload" value={form.payloadJson} />

		<div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
			<!-- Left: form cards -->
			<div class="flex min-w-0 flex-col gap-4">
				<!-- Client & Application -->
				<Card.Root class="gap-0 py-0">
					<Card.Header class="border-b px-4 py-3">
						<Card.Title
							class="text-sm font-semibold tracking-widest text-muted-foreground uppercase"
						>
							Client & Application
						</Card.Title>
					</Card.Header>
					<Card.Content class="flex flex-col gap-4 px-4 py-4">
						<div class="flex flex-col gap-2">
							<Label for="client-combobox">Client</Label>
							<ClientCombobox
								clients={form.clients}
								bind:value={form.clientId}
								onSelect={(c) => form.selectClient(c)}
								invalid={form.attemptedSubmit && !form.clientId}
							/>
						</div>

						{#if form.showTinWarning}
							<div
								class="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-400"
							>
								<IconAlertTriangle class="size-4 shrink-0" />
								<p class="min-w-0 flex-1">
									This client has no TIN on file. BIR requires the buyer's TIN on invoices of ₱500
									or more.
								</p>
								{#if canEditClients}
									<Button
										type="button"
										variant="outline"
										size="sm"
										class="h-7 shrink-0 border-amber-300 bg-transparent text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-900/40"
										onclick={() => form.openTinDialog()}
									>
										Add TIN now
									</Button>
								{/if}
							</div>
						{/if}

						<div class="flex flex-col gap-2">
							<Label for="application-combobox">Application</Label>
							<ApplicationCombobox
								applications={form.clientApplications}
								bind:value={form.applicationId}
								clientSelected={form.clientId !== ''}
								onSelect={(a) => form.selectApplication(a)}
								invalid={form.attemptedSubmit && !form.applicationId}
							/>
						</div>

						<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
							<div class="flex flex-col gap-2">
								<Label for="issue-date">Issue Date</Label>
								<Input id="issue-date" type="date" bind:value={form.issueDate} />
							</div>
							<div class="flex flex-col gap-2">
								<Label for="due-date"
									>Due Date <span class="text-muted-foreground">(optional)</span></Label
								>
								<Input id="due-date" type="date" bind:value={form.dueDate} />
							</div>
						</div>

						<div class="flex flex-col gap-2">
							<Label for="invoice-number">Invoice #</Label>
							<Input
								id="invoice-number"
								placeholder="e.g. the number on the issued BIR invoice or payment portal"
								maxlength={100}
								bind:value={form.invoiceNumber}
							/>
							<p class="text-xs text-muted-foreground">
								The official invoice number issued to the client.
							</p>
						</div>
					</Card.Content>
				</Card.Root>

				<!-- Line Items -->
				<Card.Root class="gap-0 overflow-hidden py-0">
					<Card.Header class="flex flex-row items-center justify-between border-b px-4 py-3">
						<Card.Title
							class="text-sm font-semibold tracking-widest text-muted-foreground uppercase"
						>
							Line Items
						</Card.Title>
						<span class="text-xs text-muted-foreground">
							{form.lineItems.length}
							{form.lineItems.length === 1 ? 'item' : 'items'}
						</span>
					</Card.Header>
					<Card.Content class="p-0">
						<LineItemsTable bind:items={form.lineItems} />
					</Card.Content>
				</Card.Root>

				<!-- Notes -->
				<Card.Root class="gap-0 py-0">
					<Card.Header class="border-b px-4 py-3">
						<Card.Title
							class="text-sm font-semibold tracking-widest text-muted-foreground uppercase"
						>
							Notes
						</Card.Title>
					</Card.Header>
					<Card.Content class="px-4 py-4">
						<Textarea
							rows={3}
							placeholder="Additional notes or payment terms…"
							bind:value={form.notes}
						/>
					</Card.Content>
				</Card.Root>
			</div>

			<!-- Right: sticky summary + submit -->
			<div class="flex flex-col gap-4 self-start lg:sticky lg:top-[calc(4rem+1.5rem)]">
				<VatSummaryCard breakdown={form.vatBreakdown} />

				{#if form.attemptedSubmit && form.validationMessage}
					<p class="text-sm text-destructive">{form.validationMessage}</p>
				{/if}

				<Button type="submit" class="w-full" disabled={form.submitting}>
					{#if form.submitting}
						<Spinner data-icon="inline-start" /> Creating…
					{:else}
						Create Invoice (Draft)
					{/if}
				</Button>

				<p class="text-center text-xs text-muted-foreground">
					The invoice is saved as a Draft. Review and issue it from the invoice detail page.
				</p>
			</div>
		</div>
	</form>
</div>

<ClientTinDialog
	bind:open={form.tinDialogOpen}
	client={form.selectedClient}
	onClose={() => (form.tinDialogOpen = false)}
	onSaved={(clientId, tin) => form.applySavedTin(clientId, tin)}
/>
<InvoiceDraftDialog
	bind:open={form.resumeDialogOpen}
	draft={form.pendingDraft}
	clientName={form.draftClientName}
	onResume={() => form.resumeDraft()}
	onDiscard={() => form.discardDraft()}
	onDismiss={() => form.dismissDraftPrompt()}
/>
