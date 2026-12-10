<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { formatCurrency } from '$lib/utils/formatter';
	import type { VatBreakdown } from '../create';

	/** Read-only BIR VAT breakdown shown in the sticky right rail. */
	interface Props {
		breakdown: VatBreakdown;
	}

	let { breakdown }: Props = $props();
</script>

<Card.Root class="gap-0 py-0">
	<Card.Header class="border-b px-4 py-3">
		<Card.Title class="text-sm font-semibold tracking-widest text-muted-foreground uppercase">
			VAT Breakdown
		</Card.Title>
	</Card.Header>
	<Card.Content class="space-y-3 px-4 py-4">
		<div class="flex justify-between gap-4 text-sm">
			<span class="text-muted-foreground">Vatable Sales</span>
			<span class="tabular-nums">{formatCurrency(breakdown.vatableSales)}</span>
		</div>
		<div class="flex justify-between gap-4 text-sm">
			<span class="text-muted-foreground">VAT Amount (12%)</span>
			<span class="tabular-nums">{formatCurrency(breakdown.vatAmount)}</span>
		</div>
		<div class="flex justify-between gap-4 text-sm">
			<span class="text-muted-foreground">VAT-Exempt Sales</span>
			<span class="tabular-nums">{formatCurrency(breakdown.vatExemptSales)}</span>
		</div>
		<div class="flex justify-between gap-4 text-sm">
			<span class="text-muted-foreground">Zero-Rated Sales</span>
			<span class="tabular-nums">{formatCurrency(breakdown.zeroRatedSales)}</span>
		</div>
		<Separator />
		<div class="flex justify-between gap-4 text-base font-bold">
			<span>Total Amount</span>
			<span class="tabular-nums">{formatCurrency(breakdown.totalAmount)}</span>
		</div>
	</Card.Content>
</Card.Root>
