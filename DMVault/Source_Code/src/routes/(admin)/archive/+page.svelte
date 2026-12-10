<script lang="ts">
	import type { PageProps } from './$types';
	import { ARCHIVE_COLUMN_WIDTHS, ArchivePageState } from './page.svelte';
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import { Button } from '$lib/shadcn/components/ui/button';
	import PaginationBar from '$lib/shared/components/PaginationBar.svelte';
	import SortableTableHead from '$lib/shared/components/SortableTableHead.svelte';
	import ExpiringAlertCard from '$lib/features/archive/components/ExpiringAlertCard.svelte';
	import ArchiveToolbar from '$lib/features/archive/components/ArchiveToolbar.svelte';
	import ArchiveTableRow from '$lib/features/archive/components/ArchiveTableRow.svelte';
	import RestoreItemDialog from '$lib/features/archive/components/RestoreItemDialog.svelte';
	import BatchRestoreDialog from '$lib/features/archive/components/BatchRestoreDialog.svelte';
	import BatchRestoreBar from '$lib/features/archive/components/BatchRestoreBar.svelte';
	import RestoreResultDialog from '$lib/features/archive/components/RestoreResultDialog.svelte';
	import PurgeItemDialog from '$lib/features/archive/components/PurgeItemDialog.svelte';
	import { untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconAlertCircle, IconArchive } from '@tabler/icons-svelte';

	let { data }: PageProps = $props();

	const pageState = new ArchivePageState(
		untrack(() => data.allItems),
		untrack(() => data.items),
		untrack(() => data.filters)
	);

	// Re-sync after invalidation or a URL-driven page change without losing
	// selection/overlay state.
	$effect(() => pageState.syncFrom(data.allItems, data.items, data.filters));

	let refreshing = $state(false);
	let batchConfirmOpen = $state(false);

	async function refresh(): Promise<void> {
		refreshing = true;
		await invalidate('db:archived-items');
		refreshing = false;
	}
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4">
	<!-- Header -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div class="flex flex-col gap-1">
			<h2 class="font-heading text-2xl font-bold tracking-tight">Archive</h2>
			<p class="text-sm text-muted-foreground">
				{data.totalArchived}
				{data.totalArchived === 1 ? 'item' : 'items'} in the 30-day retention window. Restore them before
				they are permanently wiped
			</p>
		</div>
	</div>

	<ExpiringAlertCard items={data.expiringItems} onReview={() => pageState.reviewExpiring()} />

	<Card.Root class="gap-0 overflow-hidden py-0">
		<ArchiveToolbar
			searchQuery={pageState.searchQuery}
			category={data.filters.category}
			categoryCounts={data.categoryCounts}
			sortRules={pageState.sortRules}
			{refreshing}
			onSearch={(q) => pageState.queueSearch(q)}
			onCategoryChange={(c) => pageState.setCategory(c)}
			onToggleSort={(c, d) => pageState.toggleSort(c, d)}
			onClearSort={() => pageState.clearSort()}
			onRefresh={refresh}
		/>

		<Table.Root class="table-fixed">
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-10">
						<input
							type="checkbox"
							checked={pageState.allVisibleSelected}
							onchange={() => pageState.toggleSelectAllVisible()}
							aria-label="Select all visible items"
							class="size-4 cursor-pointer accent-primary"
						/>
					</Table.Head>
					<SortableTableHead
						label="Name"
						direction={pageState.sortDirectionOf('name')}
						priority={pageState.sortPriorityOf('name')}
						width={pageState.columnWidths.name}
						defaultWidth={ARCHIVE_COLUMN_WIDTHS.name}
						onSort={(additive) => pageState.cycleSort('name', additive)}
						onResize={(w) => pageState.setColumnWidth('name', w)}
					/>
					<SortableTableHead
						label="Type"
						direction={pageState.sortDirectionOf('type')}
						priority={pageState.sortPriorityOf('type')}
						width={pageState.columnWidths.type}
						defaultWidth={ARCHIVE_COLUMN_WIDTHS.type}
						onSort={(additive) => pageState.cycleSort('type', additive)}
						onResize={(w) => pageState.setColumnWidth('type', w)}
					/>
					<SortableTableHead
						label="Linked To"
						width={pageState.columnWidths.linked}
						defaultWidth={ARCHIVE_COLUMN_WIDTHS.linked}
						onResize={(w) => pageState.setColumnWidth('linked', w)}
					/>
					<SortableTableHead
						label="Archived On"
						direction={pageState.sortDirectionOf('archived_at')}
						priority={pageState.sortPriorityOf('archived_at')}
						width={pageState.columnWidths.archived}
						defaultWidth={ARCHIVE_COLUMN_WIDTHS.archived}
						onSort={(additive) => pageState.cycleSort('archived_at', additive)}
						onResize={(w) => pageState.setColumnWidth('archived', w)}
					/>
					<SortableTableHead
						label="Retention"
						direction={pageState.sortDirectionOf('days_remaining')}
						priority={pageState.sortPriorityOf('days_remaining')}
						width={pageState.columnWidths.retention}
						defaultWidth={ARCHIVE_COLUMN_WIDTHS.retention}
						onSort={(additive) => pageState.cycleSort('days_remaining', additive)}
						onResize={(w) => pageState.setColumnWidth('retention', w)}
					/>
					<Table.Head class="w-10"><span class="sr-only">Actions</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#if data.loadError}
					<Table.Row>
						<Table.Cell colspan={7} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconAlertCircle /></Empty.Media>
									<Empty.Title>Failed to load archived items</Empty.Title>
									<Empty.Description>{data.loadError}</Empty.Description>
								</Empty.Header>
								<Empty.Content>
									<Button variant="outline" size="sm" onclick={refresh}>Try Again</Button>
								</Empty.Content>
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else if data.items.length === 0}
					<Table.Row>
						<Table.Cell colspan={7} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconArchive /></Empty.Media>
									<Empty.Title>No archived items</Empty.Title>
									<Empty.Description>
										{data.filters.search || data.filters.category !== 'all'
											? 'No items match the current search or filters.'
											: 'Archived clients, applications, and files will appear here for 30 days before permanent deletion.'}
									</Empty.Description>
								</Empty.Header>
								{#if data.filters.search || data.filters.category !== 'all'}
									<Empty.Content>
										<Button variant="outline" size="sm" onclick={() => pageState.clearFilters()}>
											Clear filters
										</Button>
									</Empty.Content>
								{/if}
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else}
					{#each data.items as item (item.key)}
						<ArchiveTableRow
							{item}
							selected={pageState.selected.has(item.key)}
							canPurge={data.canPurge}
							onToggleSelected={(key) => pageState.toggleSelected(key)}
							onRestore={(i) => (pageState.restoreTarget = i)}
							onPurge={(i) => (pageState.purgeTarget = i)}
						/>
					{/each}
				{/if}
			</Table.Body>
		</Table.Root>

		{#if !data.loadError && data.pagination.totalCount > 0}
			<div class="border-t p-3">
				<PaginationBar
					page={data.pagination.page}
					pageCount={data.pagination.pageCount}
					totalCount={data.pagination.totalCount}
					pageSize={data.pagination.pageSize}
					itemLabel="item"
					itemLabelPlural="items"
					onNavigate={(p) => pageState.setPage(p)}
				/>
			</div>
		{/if}
	</Card.Root>
</div>

<BatchRestoreBar
	count={pageState.selected.size}
	onRestoreAll={() => (batchConfirmOpen = true)}
	onClear={() => pageState.clearSelection()}
/>

<RestoreItemDialog
	item={pageState.restoreTarget}
	submitting={pageState.submitting}
	onSubmittingChange={(s) => (pageState.submitting = s)}
	onRestored={(outcomes) => {
		pageState.restoreTarget = null;
		pageState.restoreOutcomes = outcomes;
	}}
	onCancel={() => (pageState.restoreTarget = null)}
/>

<BatchRestoreDialog
	bind:open={batchConfirmOpen}
	items={pageState.selectedItems}
	allItems={pageState.items}
	submitting={pageState.submitting}
	onSubmittingChange={(s) => (pageState.submitting = s)}
	onRestored={(outcomes) => {
		batchConfirmOpen = false;
		pageState.clearSelection();
		pageState.restoreOutcomes = outcomes;
	}}
	onCancel={() => (batchConfirmOpen = false)}
/>

<RestoreResultDialog
	outcomes={pageState.restoreOutcomes}
	items={pageState.items}
	onClose={() => (pageState.restoreOutcomes = null)}
/>

<PurgeItemDialog
	item={pageState.purgeTarget}
	allItems={pageState.items}
	submitting={pageState.submitting}
	onSubmittingChange={(s) => (pageState.submitting = s)}
	onPurged={(name) => {
		const purgedKey = pageState.purgeTarget?.key;
		pageState.purgeTarget = null;
		if (purgedKey) pageState.selected.delete(purgedKey);
		toast.success('Permanently deleted.', { description: name });
	}}
	onCancel={() => (pageState.purgeTarget = null)}
/>
