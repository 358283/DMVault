<script lang="ts">
	import { formatCurrency } from '$lib/utils/formatter';
	import { cn } from '$lib/shadcn/utils.js';
	import {
		AGING_BUCKETS,
		AGING_BUCKET_LABELS,
		type AgingBreakdown,
		type AgingBucket
	} from '../types';
	import { IconChecks, IconClockDollar } from '@tabler/icons-svelte';

	/**
	 * AR aging breakdown - open receivables bucketed by days past due. Clicking a
	 * bucket toggles the table's `aging` filter (the same helper feeds both, so
	 * counts always match the filtered rows). Bucket amounts sum to the "Total
	 * Outstanding" headline metric.
	 */
	interface Props {
		aging: AgingBreakdown;
		activeBucket: AgingBucket | 'all';
		onSelectBucket: (bucket: AgingBucket | 'all') => void;
	}

	let { aging, activeBucket, onSelectBucket }: Props = $props();

	const BUCKET_STYLES: Record<AgingBucket, { bar: string; dot: string }> = {
		current: { bar: 'bg-emerald-500', dot: 'bg-emerald-500' },
		'1-30': { bar: 'bg-amber-500', dot: 'bg-amber-500' },
		'31-60': { bar: 'bg-orange-500', dot: 'bg-orange-500' },
		'60-plus': { bar: 'bg-red-500', dot: 'bg-red-500' }
	};

	const totalAmount = $derived(AGING_BUCKETS.reduce((sum, b) => sum + aging[b].amount, 0));
	const totalCount = $derived(AGING_BUCKETS.reduce((sum, b) => sum + aging[b].count, 0));

	function percentOf(amount: number): number {
		return totalAmount > 0 ? (amount / totalAmount) * 100 : 0;
	}

	function toggle(bucket: AgingBucket): void {
		onSelectBucket(activeBucket === bucket ? 'all' : bucket);
	}
</script>

<section
	class="rounded-xl border border-border/60 bg-card p-5 shadow-xs"
	aria-label="Accounts receivable aging breakdown"
>
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div class="flex items-center gap-3">
			<div
				class="flex size-9 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary"
			>
				<IconClockDollar class="size-4.5" />
			</div>
			<div>
				<h3 class="font-heading text-base font-bold tracking-tight text-foreground">
					AR Aging Breakdown
				</h3>
				<p class="text-xs text-muted-foreground">
					{totalCount} open {totalCount === 1 ? 'receivable' : 'receivables'} by days past due
				</p>
			</div>
		</div>
		<div class="text-right">
			<span class="block text-xs font-medium text-muted-foreground">Total Outstanding</span>
			<span class="font-heading text-xl font-extrabold tracking-tight text-foreground">
				{formatCurrency(totalAmount)}
			</span>
		</div>
	</div>

	{#if totalCount === 0}
		<div
			class="mt-4 flex items-center gap-2 rounded-lg border border-dashed border-border/70 bg-muted/30 px-4 py-6 text-sm text-muted-foreground"
		>
			<IconChecks class="size-4 text-emerald-500" />
			No open receivables. Every issued invoice is settled.
		</div>
	{:else}
		<!-- Segmented proportion bar -->
		<div
			class="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-muted/60"
			role="presentation"
		>
			{#each AGING_BUCKETS as bucket (bucket)}
				{#if aging[bucket].amount > 0}
					<div
						class={cn('h-full transition-all duration-500', BUCKET_STYLES[bucket].bar)}
						style="width: {percentOf(aging[bucket].amount)}%"
						title="{AGING_BUCKET_LABELS[bucket]}: {formatCurrency(aging[bucket].amount)}"
					></div>
				{/if}
			{/each}
		</div>

		<!-- Clickable bucket columns -->
		<div class="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
			{#each AGING_BUCKETS as bucket (bucket)}
				{@const active = activeBucket === bucket}
				<button
					type="button"
					class={cn(
						'rounded-lg border p-3 text-start transition-colors',
						active
							? 'border-primary bg-primary/5 ring-1 ring-primary/30'
							: 'border-border/60 hover:border-primary/40 hover:bg-muted/40'
					)}
					aria-pressed={active}
					aria-label="Filter table to {AGING_BUCKET_LABELS[bucket]} invoices"
					onclick={() => toggle(bucket)}
				>
					<div class="flex items-center gap-2">
						<span class={cn('size-2 shrink-0 rounded-full', BUCKET_STYLES[bucket].dot)}></span>
						<span class="truncate text-xs font-medium text-muted-foreground">
							{AGING_BUCKET_LABELS[bucket]}
						</span>
					</div>
					<div class="mt-2 text-lg font-bold tracking-tight text-foreground">
						{formatCurrency(aging[bucket].amount)}
					</div>
					<div class="text-xs text-muted-foreground">
						{aging[bucket].count}
						{aging[bucket].count === 1 ? 'invoice' : 'invoices'}
					</div>
				</button>
			{/each}
		</div>
	{/if}
</section>
