<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { IconEye } from '@tabler/icons-svelte';
	import { cn } from '$lib/shadcn/utils.js';
	import { formatCurrency, formatDate } from '$lib/utils/formatter';
	import { getAtpValidity } from '../helpers';
	import type { SettingsFormValues } from '../types';
	import AtpValidityBadge from './AtpValidityBadge.svelte';

	/**
	 * Live BIR invoice preview, renders the company header and printer/ATP
	 * footer exactly as they will appear on official invoices, updating in
	 * real time as the form changes so staff can verify line wrapping and
	 * alignment before saving.
	 */
	interface Props {
		values: SettingsFormValues;
		/** True when the preview shows unsaved edits. */
		dirty: boolean;
	}

	let { values, dirty }: Props = $props();

	const atpValidity = $derived(getAtpValidity(values.atp_date_issued || null));
	const hasFooter = $derived(values.printer_name || values.atp_number);
</script>

<Card.Root class="overflow-hidden">
	<Card.Header class="flex flex-row items-center justify-between gap-2 border-b bg-muted/30 py-3">
		<div class="flex items-center gap-2">
			<IconEye class="size-4 text-muted-foreground" />
			<Card.Title class="text-sm">Invoice Preview</Card.Title>
		</div>
		<span
			class={cn(
				'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
				dirty
					? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
					: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
			)}
		>
			<span class={cn('size-1.5 rounded-full', dirty ? 'bg-amber-500' : 'bg-emerald-500')}></span>
			{dirty ? 'Unsaved changes' : 'Saved version'}
		</span>
	</Card.Header>

	<Card.Content class="p-5">
		<!-- Company header - mirrors the BIR invoice document -->
		<div class="mb-5 border-b pb-4 text-center">
			<h2 class="text-lg leading-snug font-bold break-words">
				{values.company_name || 'Company Name'}
			</h2>
			<p class="text-sm break-words whitespace-pre-wrap text-muted-foreground">
				{values.registered_address || 'Registered Address'}
			</p>
			{#if values.tin}
				<p class="font-mono text-sm text-muted-foreground">TIN: {values.tin}</p>
			{/if}
			{#if values.contact_info}
				<p class="text-sm break-words text-muted-foreground">{values.contact_info}</p>
			{/if}
			{#if values.vat_status}
				<p class="text-xs text-muted-foreground">{values.vat_status}</p>
			{/if}
		</div>

		<!-- Sample invoice meta -->
		<div class="mb-5 flex items-start justify-between gap-4">
			<div>
				<p class="text-[10px] font-semibold tracking-widest text-muted-foreground uppercase">
					Sales Invoice
				</p>
				<p class="font-mono text-xl font-bold">INV-2026-000001</p>
			</div>
			<div class="text-right text-xs">
				<p><span class="text-muted-foreground">Date:</span> {formatDate('2026-08-03')}</p>
			</div>
		</div>

		<!-- Sample sold-to block -->
		<div class="mb-5 rounded-md bg-muted/50 p-3">
			<p class="mb-1 text-[10px] font-semibold tracking-widest text-muted-foreground uppercase">
				Sold To
			</p>
			<p class="text-sm font-medium">Sample Client Corp.</p>
			<p class="text-xs text-muted-foreground">Client address appears here</p>
		</div>

		<!-- Sample totals -->
		<div class="mb-2 ml-auto w-56 space-y-1.5 text-xs">
			<div class="flex justify-between">
				<span class="text-muted-foreground">Vatable Sales</span>
				<span>{formatCurrency(25000)}</span>
			</div>
			<div class="flex justify-between">
				<span class="text-muted-foreground">VAT Amount (12%)</span>
				<span>{formatCurrency(3000)}</span>
			</div>
			<Separator />
			<div class="flex justify-between text-sm font-bold">
				<span>Total</span>
				<span>{formatCurrency(28000)}</span>
			</div>
		</div>

		<!-- BIR footer - printer & ATP block -->
		<div class="mt-6 border-t pt-3 text-xs text-muted-foreground">
			{#if hasFooter}
				{#if values.printer_name}
					<p class="break-words">
						Printer: {values.printer_name}
						{values.printer_tin ? `(TIN: ${values.printer_tin})` : ''}
					</p>
				{/if}
				{#if values.atp_number}
					<p class="break-words">
						ATP No.: {values.atp_number}
						{values.atp_date_issued ? `(Issued: ${formatDate(values.atp_date_issued)})` : ''}
					</p>
				{/if}
				{#if atpValidity && atpValidity.status !== 'valid'}
					<div class="mt-2">
						<AtpValidityBadge validity={atpValidity} />
					</div>
				{/if}
			{:else}
				<p class="italic">Printer & ATP details will appear here once configured.</p>
			{/if}
		</div>
	</Card.Content>
</Card.Root>
