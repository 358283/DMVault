<script lang="ts">
	import type { PageProps } from './$types';
	import { FilesPageState } from './page.svelte';
	import StorageOverviewHeader from '$lib/features/files/components/StorageOverviewHeader.svelte';
	import FilesDirectoryToolbar from '$lib/features/files/components/FilesDirectoryToolbar.svelte';
	import ClientFolderGrid from '$lib/features/files/components/ClientFolderGrid.svelte';
	import ClientFolderList from '$lib/features/files/components/ClientFolderList.svelte';
	import ArchiveFolderDialog from '$lib/features/files/components/ArchiveFolderDialog.svelte';
	import ScanHistoryDialog from '$lib/features/files/components/ScanHistoryDialog.svelte';
	import PaginationBar from '$lib/shared/components/PaginationBar.svelte';
	import LoadingOverlay from '$lib/shared/components/LoadingOverlay.svelte';
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Alert, AlertTitle, AlertDescription } from '$lib/shadcn/components/ui/alert';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Skeleton } from '$lib/shadcn/components/ui/skeleton';
	import { hasPermission } from '$lib/constants/permissions';
	import { serializeFolderSorts } from '$lib/features/files/types';
	import { navigating, page } from '$app/state';
	import { invalidate } from '$app/navigation';
	import { untrack } from 'svelte';
	import { IconAlertCircle, IconArchive, IconFolderOff } from '@tabler/icons-svelte';

	const SKELETON_ROWS = [1, 2, 3, 4, 5] as const;
	let { data }: PageProps = $props();
	const state = new FilesPageState(untrack(() => data.filters.search));

	$effect(() => {
		state.searchDraft = data.filters.search;
	});

	const canArchive = $derived(hasPermission(data.permissions ?? [], 'clients.archive'));
	const filters = $derived(data.filters);
	const sorts = $derived(filters.sorts);
	// const activeFilterCount = $derived(filters.type !== 'all' ? 1 : 0);
	const sortCount = $derived(sorts.length);
	const hasChips = $derived(
		filters.search.trim() !== '' || filters.type !== 'all' || sortCount > 0
	);
	const isBusy = $derived(navigating.to !== null || state.refreshing);
	const isNavigatingAway = $derived(
		navigating.to !== null && navigating.to.route.id !== page.route.id
	);

	async function refresh(): Promise<void> {
		state.refreshing = true;
		await invalidate('db:client-profiles');
		state.refreshing = false;
	}
</script>

<svelte:head><title>Client Files & Storage Directory | DMVault</title></svelte:head>

<div class="mx-auto w-full max-w-7xl space-y-6 pb-12">
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
				Client Folder Directory & Storage
			</h1>
			<p class="mt-1 text-sm font-medium text-muted-foreground">
				{data.pagination.totalCount}
				{data.pagination.totalCount === 1 ? 'folder' : 'folders'} on record
			</p>
		</div>
		{#if hasPermission(data.permissions ?? [], 'files.archive')}
			<Button variant="outline" href="/archive?type=files">
				<IconArchive data-icon="inline-start" /> View Archived
			</Button>
		{/if}
	</div>

	{#if data.error}
		<Alert variant="destructive">
			<IconAlertCircle class="size-4" />
			<AlertTitle>Error Loading Directory</AlertTitle>
			<AlertDescription>{data.error}</AlertDescription>
		</Alert>
	{/if}

	<StorageOverviewHeader
		storageSizeBytes={data.storageSizeBytes}
		totalFilesCount={data.totalFilesCount}
		latestScan={data.latestScan}
		onOpenScanHistory={() => state.openScanHistory()}
	/>

	<Card.Root class="gap-0 overflow-hidden py-0">
		<FilesDirectoryToolbar
			searchQuery={state.searchDraft}
			typeFilter={filters.type}
			{sorts}
			viewMode={state.viewMode}
			{isBusy}
			onSearchChange={(q) => state.queueSearch(q)}
			onTypeFilterChange={(t) => state.updateParams({ type: t === 'all' ? null : t })}
			onSortsChange={(s) => state.updateParams({ sort: serializeFolderSorts(s) })}
			onViewModeChange={(mode) => state.setViewMode(mode)}
			onClearAll={() => state.clearFilters()}
			onRefresh={refresh}
		/>

		<div class="p-4">
			{#if isBusy}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
					{#each SKELETON_ROWS as row (row)}
						<div class="space-y-5 rounded-2xl border p-5">
							<Skeleton class="h-12 w-full" /><Skeleton class="h-20 w-full" />
						</div>
					{/each}
				</div>
			{:else if data.clients.length === 0}
				<div
					class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-card/50 p-12 text-center"
				>
					<IconFolderOff class="mb-4 size-10 text-muted-foreground" />
					<h3 class="text-lg font-bold text-foreground">No client folders found</h3>
					<p class="mt-1 max-w-sm text-sm text-muted-foreground">
						{hasChips
							? 'No client folders match your search or filters.'
							: 'There are currently no active client profiles in the directory.'}
					</p>
					{#if hasChips}<Button
							variant="outline"
							size="sm"
							class="mt-4"
							onclick={() => state.clearFilters()}>Clear filters</Button
						>{/if}
				</div>
			{:else if state.viewMode === 'grid'}
				<ClientFolderGrid
					clients={data.clients}
					{canArchive}
					onArchive={(client) => state.openArchiveDialog(client)}
				/>
			{:else}
				<ClientFolderList
					clients={data.clients}
					{canArchive}
					onArchive={(client) => state.openArchiveDialog(client)}
				/>
			{/if}
		</div>

		{#if !data.error && data.pagination.totalCount > 0}
			<div class="border-t p-3">
				<PaginationBar
					page={data.pagination.page}
					pageCount={data.pagination.pageCount}
					totalCount={data.pagination.totalCount}
					pageSize={data.pagination.pageSize}
					itemLabel="client folder"
					itemLabelPlural="client folders"
					onNavigate={(p) => state.updateParams({ page: String(p) })}
				/>
			</div>
		{/if}
	</Card.Root>
</div>

<LoadingOverlay open={isNavigatingAway} label="Loading files…" />
<ArchiveFolderDialog client={state.archivingClient} onClose={() => state.closeArchiveDialog()} />
<ScanHistoryDialog bind:open={state.scanHistoryOpen} onClose={() => state.closeScanHistory()} />
