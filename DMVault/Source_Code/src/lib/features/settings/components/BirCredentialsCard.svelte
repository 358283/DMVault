<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import DatePicker from '$lib/shared/components/DatePicker.svelte';
	import TinInput from '$lib/shared/components/TinInput.svelte';
	import { IconPrinter } from '@tabler/icons-svelte';
	import { formatDate } from '$lib/utils/formatter';
	import { isValidTin } from '$lib/utils/tin';
	import { getAtpValidity } from '../helpers';
	import AtpValidityBadge from './AtpValidityBadge.svelte';

	/**
	 * BIR printer & ATP credentials - the invoice footer block. The ATP
	 * validity badge tracks BIR's 5-year window next to the date field.
	 * Form values are plain strings ('' = unset); null conversion happens
	 * at the submit boundary.
	 */
	interface Props {
		editing: boolean;
		printerName: string;
		printerTin: string;
		atpNumber: string;
		atpDateIssued: string;
	}

	let {
		editing,
		printerName = $bindable(),
		printerTin = $bindable(),
		atpNumber = $bindable(),
		atpDateIssued = $bindable()
	}: Props = $props();

	const printerTinInvalid = $derived(printerTin.trim().length > 0 && !isValidTin(printerTin));
	const atpValidity = $derived(getAtpValidity(atpDateIssued || null));
</script>

<Card.Root>
	<Card.Header class="flex flex-row items-center gap-2">
		<IconPrinter class="size-5 text-muted-foreground" />
		<div>
			<Card.Title>BIR Printer & ATP Details</Card.Title>
			<Card.Description>Required for official BIR-compliant invoice footers</Card.Description>
		</div>
	</Card.Header>
	<Card.Content>
		{#if editing}
			<div class="space-y-4">
				<div class="grid gap-4 sm:grid-cols-2">
					<div class="space-y-2">
						<Label for="printer_name">Printer Name</Label>
						<Input
							id="printer_name"
							name="printer_name"
							bind:value={printerName}
							placeholder="BIR-accredited printer"
							maxlength={200}
						/>
					</div>
					<div class="space-y-2">
						<Label for="printer_tin">Printer TIN</Label>
						<TinInput
							id="printer_tin"
							name="printer_tin"
							bind:value={printerTin}
							aria-invalid={printerTinInvalid}
						/>
						{#if printerTinInvalid}
							<p class="text-xs text-destructive">TIN must be 9 or 12 digits.</p>
						{/if}
					</div>
				</div>

				<div class="grid gap-4 sm:grid-cols-2">
					<div class="space-y-2">
						<Label for="atp_number">ATP Number</Label>
						<Input
							id="atp_number"
							name="atp_number"
							bind:value={atpNumber}
							placeholder="Authority to Print No."
							maxlength={50}
						/>
					</div>
					<div class="space-y-2">
						<div class="flex items-center justify-between gap-2">
							<Label for="atp_date_issued">ATP Date Issued</Label>
							<AtpValidityBadge validity={atpValidity} />
						</div>
						<DatePicker
							id="atp_date_issued"
							value={atpDateIssued || null}
							onValueChange={(v) => (atpDateIssued = v ?? '')}
						/>
						<input type="hidden" name="atp_date_issued" value={atpDateIssued} />
						<p class="text-xs text-muted-foreground">
							BIR ATPs lapse 5 years after the date issued.
						</p>
					</div>
				</div>
			</div>
		{:else}
			<dl class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">Printer Name</dt>
					<dd class="text-sm font-medium">{printerName || 'N/A'}</dd>
				</div>
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">Printer TIN</dt>
					<dd class="font-mono text-sm font-medium">{printerTin || 'N/A'}</dd>
				</div>
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">ATP Number</dt>
					<dd class="font-mono text-sm font-medium">{atpNumber || 'N/A'}</dd>
				</div>
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">ATP Date Issued</dt>
					<dd class="flex flex-wrap items-center gap-2 text-sm font-medium">
						{atpDateIssued ? formatDate(atpDateIssued) : 'N/A'}
						<AtpValidityBadge validity={atpValidity} />
					</dd>
				</div>
			</dl>
		{/if}
	</Card.Content>
</Card.Root>
