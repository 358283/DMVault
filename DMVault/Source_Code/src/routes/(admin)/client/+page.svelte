<script lang="ts">
	import type { PageProps } from './$types';
	import { ClientsPageState } from './page.svelte';
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Skeleton } from '$lib/shadcn/components/ui/skeleton';
	import ClientTableRow from '$lib/features/clients/components/ClientTableRow.svelte';
	import ClientFilters from '$lib/features/clients/components/ClientFilters.svelte';
	import ClientSort from '$lib/features/clients/components/ClientSort.svelte';
	import ClientSheet from '$lib/features/clients/components/ClientSheet.svelte';
	import ArchiveClientDialog from '$lib/features/clients/components/ArchiveClientDialog.svelte';
	import PaginationBar from '$lib/shared/components/PaginationBar.svelte';
	import { hasPermission } from '$lib/constants/permissions';
	import {
		serializeSorts,
		SORTABLE_COLUMN_LABELS,
		type ClientSortColumn
	} from '$lib/features/clients/types';
	import { navigating } from '$app/state';
	import { invalidate } from '$app/navigation';
	import { slide } from 'svelte/transition';
	import { untrack } from 'svelte';
	import {
		IconAlertCircle,
		IconArchive,
		IconRefresh,
		IconSearch,
		IconUsers,
		IconX
	} from '@tabler/icons-svelte';

	const SKELETON_ROWS = [1, 2, 3, 4, 5] as const;

	let { data }: PageProps = $props();

	const state = new ClientsPageState(untrack(() => data.filters.search));

	$effect(() => {
		state.searchDraft = data.filters.search;
	});

	const permissions = $derived(data.permissions ?? []);
	const canArchive = $derived(hasPermission(permissions, 'clients.archive'));

	const isBusy = $derived(navigating.to !== null || state.refreshing);
	const filters = $derived(data.filters);
	const sorts = $derived(filters.sorts);
	const sortCount = $derived(serializeSorts(sorts) === null ? 0 : sorts.length);
	const activeFilterCount = $derived(filters.type !== 'all' ? 1 : 0);
	const hasChips = $derived(activeFilterCount > 0 || filters.search.trim() !== '' || sortCount > 0);

	function removeSort(column: ClientSortColumn): void {
		const updated = sorts.filter((s) => s.column !== column);
		state.updateParams({ sort: serializeSorts(updated) });
	}

	async function refresh(): Promise<void> {
		state.refreshing = true;
		await invalidate('db:client-profiles');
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
			<h2 class="font-heading text-2xl font-bold tracking-tight">Client Profiles</h2>
			<p class="text-sm text-muted-foreground">
				{data.pagination.totalCount} client information on record
			</p>
		</div>
		{#if canArchive}
			<Button variant="outline" href="/archive?type=clients">
				<IconArchive data-icon="inline-start" /> View Archived
			</Button>
		{/if}
	</div>

	<Card.Root class="gap-0 overflow-hidden py-0">
		<!-- Toolbar -->
		<div class="flex flex-wrap items-center gap-2 border-b p-3">
			<div class="relative min-w-52 flex-1 sm:max-w-sm">
				<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					value={state.searchDraft}
					oninput={(e) => state.queueSearch(e.currentTarget.value)}
					type="search"
					placeholder="Search for client…"
					class="pl-9"
				/>
			</div>
			<ClientFilters
				type={filters.type}
				activeCount={activeFilterCount}
				onTypeChange={(v) => state.updateParams({ type: v === 'all' ? null : v })}
				onClear={() => state.updateParams({ type: null })}
			/>
			<ClientSort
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
				aria-label="Refresh client profiles"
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
				<span class="text-xs font-medium text-muted-foreground">Active:</span>
				{#if filters.search.trim() !== ''}
					{@render filterChip(
						`Search: "${filters.search}"`,
						() => {
							state.searchDraft = '';
							state.updateParams({ search: null });
						},
						'Clear search filter'
					)}
				{/if}
				{#if filters.type !== 'all'}
					{@render filterChip(
						`Type: ${filters.type === 'company' ? 'Company' : 'Individual'}`,
						() => state.updateParams({ type: null }),
						'Clear client type filter'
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
					class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
					onclick={() => state.clearFilters()}
				>
					Reset all
				</Button>
			</div>
		{/if}

		<!-- Error alert -->
		{#if data.error}
			<div class="flex items-center gap-3 border-b bg-destructive/10 p-4 text-destructive">
				<IconAlertCircle class="size-5 shrink-0" />
				<p class="text-sm font-medium">{data.error}</p>
			</div>
		{/if}

		<!-- Table -->
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>Client Name</Table.Head>
					<Table.Head>Type</Table.Head>
					<Table.Head>Email</Table.Head>
					<Table.Head>Mobile Number</Table.Head>
					<Table.Head>Recorded Date</Table.Head>
					<Table.Head class="w-10"><span class="sr-only">Actions</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#if isBusy}
					{#each SKELETON_ROWS as i (i)}
						<Table.Row>
							<Table.Cell><Skeleton class="h-4 w-36" /></Table.Cell>
							<Table.Cell><Skeleton class="h-5 w-20 rounded-full" /></Table.Cell>
							<Table.Cell><Skeleton class="h-4 w-32" /></Table.Cell>
							<Table.Cell><Skeleton class="h-4 w-28" /></Table.Cell>
							<Table.Cell><Skeleton class="h-4 w-24" /></Table.Cell>
							<Table.Cell><Skeleton class="size-8 rounded-md" /></Table.Cell>
						</Table.Row>
					{/each}
				{:else if data.clients.length === 0}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell colspan={6} class="h-64 text-center">
							<Empty.Root class="py-8">
								<Empty.Header>
									<Empty.Media variant="icon">
										<IconUsers class="size-6" />
									</Empty.Media>
									<Empty.Title>No Client Profiles Found</Empty.Title>
									<Empty.Description>
										{hasChips
											? 'No clients match your filter criteria. Try clearing or adjusting filters.'
											: 'No client profiles recorded yet.'}
									</Empty.Description>
								</Empty.Header>
								{#if hasChips}
									<Button variant="outline" size="sm" onclick={() => state.clearFilters()}>
										Clear Filters
									</Button>
								{/if}
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else}
					{#each data.clients as client (client.client_id)}
						<ClientTableRow
							{client}
							{canArchive}
							onQuickView={(c) => state.openQuickView(c)}
							onArchive={(c) => state.openArchive(c)}
						/>
					{/each}
				{/if}
			</Table.Body>
		</Table.Root>

		<!-- Footer Pagination -->
		{#if !data.error && data.pagination.totalCount > 0}
			<div class="border-t p-3">
				<PaginationBar
					page={data.pagination.page}
					pageCount={data.pagination.pageCount}
					totalCount={data.pagination.totalCount}
					pageSize={data.pagination.pageSize}
					onNavigate={(p: number) => state.updateParams({ page: String(p) })}
				/>
			</div>
		{/if}
	</Card.Root>
</div>

<!-- Overlays -->
<ClientSheet bind:sheetOpen={state.sheetOpen} data={state.selectedClient} />

<ArchiveClientDialog
	bind:open={state.archiveOpen}
	client={state.archiveTarget}
	onClose={() => state.closeArchive()}
/>
