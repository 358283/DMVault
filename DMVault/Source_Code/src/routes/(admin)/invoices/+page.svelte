<script lang="ts">
	import type { PageProps } from './$types';
	import { InvoicesPageState } from './page.svelte';
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Skeleton } from '$lib/shadcn/components/ui/skeleton';
	import InvoiceTableRow from '$lib/features/invoices/components/InvoiceTableRow.svelte';
	import InvoiceFilters from '$lib/features/invoices/components/InvoiceFilters.svelte';
	import InvoiceSort from '$lib/features/invoices/components/InvoiceSort.svelte';
	import InvoiceStatsCards from '$lib/features/invoices/components/InvoiceStatsCards.svelte';
	import InvoiceAgingCard from '$lib/features/invoices/components/InvoiceAgingCard.svelte';
	import InvoiceSheet from '$lib/features/invoices/components/InvoiceSheet.svelte';
	import DateRangePicker from '$lib/shared/components/DateRangePicker.svelte';
	import PaginationBar from '$lib/shared/components/PaginationBar.svelte';
	import LoadingOverlay from '$lib/shared/components/LoadingOverlay.svelte';
	import { hasPermission } from '$lib/constants/permissions';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import {
		AGING_BUCKET_LABELS,
		serializeSorts,
		SORTABLE_COLUMN_LABELS,
		type InvoiceSortColumn
	} from '$lib/features/invoices/types';
	import { navigating, page } from '$app/state';
	import { goto, invalidate } from '$app/navigation';
	import { slide } from 'svelte/transition';
	import { untrack } from 'svelte';
	import {
		IconAlertCircle,
		IconBuilding,
		IconChevronDown,
		IconPlus,
		IconReceipt,
		IconRefresh,
		IconSearch,
		IconSettings,
		IconX
	} from '@tabler/icons-svelte';

	const SKELETON_ROWS = [1, 2, 3, 4, 5] as const;

	let { data }: PageProps = $props();

	const state = new InvoicesPageState(untrack(() => data.filters.search));

	$effect(() => {
		state.searchDraft = data.filters.search;
	});

	const canCreate = $derived(hasPermission(data.permissions ?? [], 'invoices.create'));
	const canManageSettings = $derived(hasPermission(data.permissions ?? [], 'system.details'));
	const isBusy = $derived(navigating.to !== null || state.refreshing);
	// True only when leaving this route - search/sort/filter/pagination are
	// same-route goto() calls and keep showing skeleton rows instead
	const isNavigatingAway = $derived(
		navigating.to !== null && navigating.to.route.id !== page.route.id
	);
	const filters = $derived(data.filters);
	const sorts = $derived(filters.sorts);
	const sortCount = $derived(serializeSorts(sorts) === null ? 0 : sorts.length);

	// The Filters popover badge counts only what it controls (status + category);
	// the date pickers and aging card surface their own active state.
	const filtersButtonCount = $derived(
		(filters.status !== 'all' ? 1 : 0) + (filters.category !== 'all' ? 1 : 0)
	);
	const issueRangeActive = $derived(filters.issueFrom !== null || filters.issueTo !== null);
	const dueRangeActive = $derived(filters.dueFrom !== null || filters.dueTo !== null);
	const agingActive = $derived(filters.aging !== 'all');
	const activeFilterCount = $derived(
		filtersButtonCount +
			(issueRangeActive ? 1 : 0) +
			(dueRangeActive ? 1 : 0) +
			(agingActive ? 1 : 0)
	);
	const hasChips = $derived(activeFilterCount > 0 || filters.search.trim() !== '' || sortCount > 0);

	const categoryLabel = $derived(
		filters.category === 'all' ? '' : filters.category === 'individual' ? 'Individual' : 'Corporate'
	);
	const agingLabel = $derived(filters.aging === 'all' ? '' : AGING_BUCKET_LABELS[filters.aging]);

	function removeSort(column: InvoiceSortColumn): void {
		const updated = sorts.filter((s) => s.column !== column);
		state.updateParams({ sort: serializeSorts(updated) });
	}

	/** Compact chip label for a date range, e.g. "Jan 1 - Jan 31". */
	function rangeLabel(from: string | null, to: string | null): string {
		const fmt = (iso: string) =>
			new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
		if (from && to) return `${fmt(from)} - ${fmt(to)}`;
		if (from) return `From ${fmt(from)}`;
		return `Until ${fmt(to as string)}`;
	}

	async function refresh(): Promise<void> {
		state.refreshing = true;
		await invalidate('db:invoices');
		state.refreshing = false;
	}
</script>

{#snippet filterChip(label: string, onRemove: () => void, ariaLabel: string)}
	<span
		class="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary transition-colors"
	>
		{label}
		<button
			onclick={onRemove}
			class="rounded-full p-0.5 transition-colors hover:bg-primary/20"
			aria-label={ariaLabel}
		>
			<IconX class="size-3" />
		</button>
	</span>
{/snippet}

<div class="flex flex-col gap-4">
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div class="flex flex-col gap-1">
			<h2 class="font-heading text-2xl font-bold tracking-tight">Invoices</h2>
			<p class="text-sm text-muted-foreground">
				{data.pagination.totalCount}
				{data.pagination.totalCount === 1 ? 'invoice' : 'invoices'} on record
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if canManageSettings}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="outline">
								<IconSettings data-icon="inline-start" />
								Invoice Settings
								<IconChevronDown data-icon="inline-end" />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="w-56">
						<DropdownMenu.Item class="cursor-pointer gap-2" onclick={() => goto('/system/details')}>
							<IconBuilding />
							BIR Details
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/if}
			{#if canCreate}
				<Button variant="default" href="/invoices/new">
					<IconPlus data-icon="inline-start" /> New Invoice
				</Button>
			{/if}
		</div>
	</div>

	<InvoiceStatsCards stats={data.stats} monthLabel={data.monthLabel} />

	<InvoiceAgingCard
		aging={data.aging}
		activeBucket={filters.aging}
		onSelectBucket={(bucket) => state.updateParams({ aging: bucket === 'all' ? null : bucket })}
	/>

	<Card.Root class="gap-0 overflow-hidden py-0">
		<!-- Toolbar -->
		<div class="flex flex-wrap items-center gap-2 border-b p-3">
			<div class="relative min-w-52 flex-1 sm:max-w-sm">
				<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					value={state.searchDraft}
					oninput={(e) => state.queueSearch(e.currentTarget.value)}
					type="search"
					placeholder="Search invoice #, client, or application…"
					class="pl-9"
				/>
			</div>
			<InvoiceFilters
				status={filters.status}
				category={filters.category}
				activeCount={filtersButtonCount}
				onStatusChange={(v) => state.updateParams({ status: v === 'all' ? null : v })}
				onCategoryChange={(v) => state.updateParams({ category: v === 'all' ? null : v })}
				onClear={() => state.updateParams({ status: null, category: null })}
			/>
			<DateRangePicker
				label="Issue Date"
				start={filters.issueFrom}
				end={filters.issueTo}
				onChange={(s, e) => state.updateParams({ issueFrom: s, issueTo: e })}
			/>
			<DateRangePicker
				label="Due Date"
				start={filters.dueFrom}
				end={filters.dueTo}
				onChange={(s, e) => state.updateParams({ dueFrom: s, dueTo: e })}
			/>
			<InvoiceSort
				{sorts}
				activeCount={sortCount}
				onSortsChange={(s) => state.updateParams({ sort: serializeSorts(s) })}
			/>
			<Button
				variant="outline"
				size="icon"
				class="ms-auto"
				disabled={isBusy}
				onclick={refresh}
				aria-label="Refresh invoices"
			>
				<IconRefresh class={isBusy ? 'animate-spin' : ''} />
			</Button>
		</div>

		<!-- Active filter chips -->
		{#if hasChips}
			<div
				class="flex flex-wrap items-center gap-2 border-b px-3 py-2"
				transition:slide|local={{ duration: 150 }}
			>
				<span class="text-xs font-medium text-muted-foreground">Active filters:</span>
				{#if filters.search.trim() !== ''}
					{@render filterChip(
						`Search: ${filters.search}`,
						() => {
							state.searchDraft = '';
							state.updateParams({ search: null });
						},
						'Remove search filter'
					)}
				{/if}
				{#if filters.status !== 'all'}
					{@render filterChip(
						`Status: ${filters.status}`,
						() => state.updateParams({ status: null }),
						'Remove status filter'
					)}
				{/if}
				{#if filters.category !== 'all'}
					{@render filterChip(
						`Category: ${categoryLabel}`,
						() => state.updateParams({ category: null }),
						'Remove category filter'
					)}
				{/if}
				{#if issueRangeActive}
					{@render filterChip(
						`Issued: ${rangeLabel(filters.issueFrom, filters.issueTo)}`,
						() => state.updateParams({ issueFrom: null, issueTo: null }),
						'Remove issue date filter'
					)}
				{/if}
				{#if dueRangeActive}
					{@render filterChip(
						`Due: ${rangeLabel(filters.dueFrom, filters.dueTo)}`,
						() => state.updateParams({ dueFrom: null, dueTo: null }),
						'Remove due date filter'
					)}
				{/if}
				{#if agingActive}
					{@render filterChip(
						`Aging: ${agingLabel}`,
						() => state.updateParams({ aging: null }),
						'Remove aging filter'
					)}
				{/if}
				{#each sorts as sort (sort.column)}
					{@render filterChip(
						`Sort: ${SORTABLE_COLUMN_LABELS[sort.column]} (${sort.dir})`,
						() => removeSort(sort.column),
						`Remove ${SORTABLE_COLUMN_LABELS[sort.column]} sort`
					)}
				{/each}
				<Button
					variant="ghost"
					size="sm"
					class="h-7 px-2 text-xs font-semibold text-muted-foreground hover:text-foreground"
					onclick={() => state.clearFilters()}
				>
					Reset all
				</Button>
			</div>
		{/if}

		<!-- Table -->
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Invoice #</Table.Head>
					<Table.Head>Client</Table.Head>
					<Table.Head>Application</Table.Head>
					<Table.Head>Issue Date</Table.Head>
					<Table.Head>Due Date</Table.Head>
					<Table.Head class="text-right">Total</Table.Head>
					<Table.Head class="text-right">Balance</Table.Head>
					<Table.Head>Status</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#if data.error}
					<Table.Row>
						<Table.Cell colspan={8} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconAlertCircle /></Empty.Media>
									<Empty.Title>Failed to load invoices</Empty.Title>
									<Empty.Description>{data.error}</Empty.Description>
								</Empty.Header>
								<Empty.Content>
									<Button variant="outline" size="sm" onclick={refresh}>Try Again</Button>
								</Empty.Content>
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else if isBusy}
					{#each SKELETON_ROWS as row (row)}
						<Table.Row>
							<Table.Cell><Skeleton class="h-4 w-20" /></Table.Cell>
							<Table.Cell><Skeleton class="h-4 w-28" /></Table.Cell>
							<Table.Cell><Skeleton class="h-4 w-full max-w-48" /></Table.Cell>
							<Table.Cell><Skeleton class="h-4 w-20" /></Table.Cell>
							<Table.Cell><Skeleton class="h-4 w-20" /></Table.Cell>
							<Table.Cell><Skeleton class="ms-auto h-4 w-16" /></Table.Cell>
							<Table.Cell><Skeleton class="ms-auto h-4 w-16" /></Table.Cell>
							<Table.Cell><Skeleton class="h-5 w-20 rounded-full" /></Table.Cell>
						</Table.Row>
					{/each}
				{:else if data.invoices.length === 0}
					<Table.Row>
						<Table.Cell colspan={8} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconReceipt /></Empty.Media>
									<Empty.Title>No invoices found</Empty.Title>
									<Empty.Description>
										{hasChips
											? 'No invoices match the current search or filters.'
											: 'Invoices issued to clients will appear here.'}
									</Empty.Description>
								</Empty.Header>
								{#if hasChips}
									<Empty.Content>
										<Button variant="outline" size="sm" onclick={() => state.clearFilters()}>
											Clear filters
										</Button>
									</Empty.Content>
								{/if}
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else}
					{#each data.invoices as invoice (invoice.invoice_id)}
						<InvoiceTableRow {invoice} onQuickView={(inv) => state.openQuickView(inv)} />
					{/each}
				{/if}
			</Table.Body>
		</Table.Root>

		<!-- Pagination -->
		{#if !data.error && data.pagination.totalCount > 0}
			<div class="border-t p-3">
				<PaginationBar
					page={data.pagination.page}
					pageCount={data.pagination.pageCount}
					totalCount={data.pagination.totalCount}
					pageSize={data.pagination.pageSize}
					itemLabel="invoice"
					itemLabelPlural="invoices"
					onNavigate={(p) => state.updateParams({ page: String(p) })}
				/>
			</div>
		{/if}
	</Card.Root>
</div>

<LoadingOverlay open={isNavigatingAway} label="Loading invoice…" />
<InvoiceSheet data={state.selectedInvoice} bind:sheetOpen={state.sheetOpen} />
