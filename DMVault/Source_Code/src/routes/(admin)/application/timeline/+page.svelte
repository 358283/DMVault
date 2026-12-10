<script lang="ts">
	import type { PageProps } from './$types';
	import { TimelinePageState } from './page.svelte';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Skeleton } from '$lib/shadcn/components/ui/skeleton';
	import TimelineToolbar from '$lib/features/timeline/components/TimelineToolbar.svelte';
	import TimelineCard from '$lib/features/timeline/components/TimelineCard.svelte';
	import DeadlineCalendar from '$lib/features/timeline/components/DeadlineCalendar.svelte';
	import PaginationBar from '$lib/shared/components/PaginationBar.svelte';
	import LoadingOverlay from '$lib/shared/components/LoadingOverlay.svelte';
	import { hasPermission } from '$lib/constants/permissions';
	import {
		serializeTimelineSorts,
		TIMELINE_SORT_LABELS,
		type TimelineSortColumn
	} from '$lib/features/timeline/types';
	import { todayLocalISO } from '$lib/features/timeline/helpers';
	import { navigating, page } from '$app/state';
	import { invalidate } from '$app/navigation';
	import { untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { slide } from 'svelte/transition';
	import { IconAlertCircle, IconLayoutList, IconTimeline, IconX } from '@tabler/icons-svelte';

	const SKELETON_CARDS = [1, 2, 3] as const;
	const CALENDAR_SKELETON_CELLS = Array.from({ length: 35 }, (_, i) => i + 1);

	let { data }: PageProps = $props();

	const state = new TimelinePageState(untrack(() => data.filters.search));

	$effect(() => {
		state.searchDraft = data.filters.search;
	});

	const permissions = $derived(data.permissions ?? []);
	const canEdit = $derived(hasPermission(permissions, 'applications.edit'));
	const canUploadFiles = $derived(hasPermission(permissions, 'files.upload'));
	const isAdmin = $derived(data.profile?.role === 'System Admin');

	const isBusy = $derived(navigating.to !== null || state.refreshing);
	const isNavigatingAway = $derived(
		navigating.to !== null && navigating.to.route.id !== page.route.id
	);
	const filters = $derived(data.filters);
	const sorts = $derived(filters.sorts);
	const sortCount = $derived(serializeTimelineSorts(sorts) === null ? 0 : sorts.length);
	const activeFilterCount = $derived(
		(filters.status !== 'all' ? 1 : 0) + (filters.team !== 'all' ? 1 : 0)
	);
	const hasChips = $derived(activeFilterCount > 0 || filters.search.trim() !== '' || sortCount > 0);
	/** Client-local today drives all urgency math on the page. */
	const today = todayLocalISO();

	const tasksByApp = $derived.by(() => {
		const map = new SvelteMap<string, typeof data.tasks>();
		for (const task of data.tasks) {
			const existing = map.get(task.application_id) ?? [];
			existing.push(task);
			map.set(task.application_id, existing);
		}
		return map;
	});

	const filesByApp = $derived.by(() => {
		const map = new SvelteMap<string, typeof data.fileSummaries>();
		for (const file of data.fileSummaries) {
			const existing = map.get(file.application_id) ?? [];
			existing.push(file);
			map.set(file.application_id, existing);
		}
		return map;
	});

	function removeSort(column: TimelineSortColumn): void {
		const updated = sorts.filter((s) => s.column !== column);
		state.updateParams({ sort: serializeTimelineSorts(updated) });
	}

	async function refresh(): Promise<void> {
		state.refreshing = true;
		await invalidate('db:timeline');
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
			<h2 class="font-heading text-2xl font-bold tracking-tight">Application Timeline</h2>
			<p class="text-sm text-muted-foreground">
				{#if filters.view === 'calendar'}
					Deadlines and task due dates across all assigned cases
				{:else}
					{data.pagination.totalCount}
					{data.pagination.totalCount === 1 ? 'active case' : 'active cases'} · track progress and manage
					case tasks
				{/if}
			</p>
		</div>
		<Button variant="outline" href="/application">
			<IconLayoutList data-icon="inline-start" /> Table View
		</Button>
	</div>

	<Card.Root class="gap-0 overflow-hidden py-0">
		<TimelineToolbar
			searchDraft={state.searchDraft}
			status={filters.status}
			overdueCount={data.overdueCount}
			team={filters.team}
			teamRoles={data.teamRoles}
			showTeamFilter={isAdmin}
			{sorts}
			view={filters.view}
			{isBusy}
			onSearch={(v) => state.queueSearch(v)}
			onStatusChange={(v) => state.updateParams({ status: v === 'all' ? null : v })}
			onTeamChange={(v) => state.updateParams({ team: v === 'all' ? null : v })}
			onSortsChange={(s) => state.updateParams({ sort: serializeTimelineSorts(s) })}
			onViewChange={(v) => state.setView(v)}
			onRefresh={refresh}
		/>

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
						`Status: ${filters.status === 'overdue' ? 'Overdue' : filters.status}`,
						() => state.updateParams({ status: null }),
						'Remove status filter'
					)}
				{/if}
				{#if filters.team !== 'all'}
					{@render filterChip(
						`Team: ${filters.team}`,
						() => state.updateParams({ team: null }),
						'Remove team filter'
					)}
				{/if}
				{#each sorts as sort (sort.column)}
					{@render filterChip(
						`Sort: ${TIMELINE_SORT_LABELS[sort.column]} (${sort.dir})`,
						() => removeSort(sort.column),
						`Remove ${TIMELINE_SORT_LABELS[sort.column]} sort`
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

		{#if data.error}
			<Empty.Root class="py-16">
				<Empty.Header>
					<Empty.Media variant="icon"><IconAlertCircle /></Empty.Media>
					<Empty.Title>Failed to load the timeline</Empty.Title>
					<Empty.Description>{data.error}</Empty.Description>
				</Empty.Header>
				<Empty.Content>
					<Button variant="outline" size="sm" onclick={refresh}>Try Again</Button>
				</Empty.Content>
			</Empty.Root>
		{:else if filters.view === 'calendar'}
			{#if isBusy && data.calendar.applications.length === 0}
				<div class="grid grid-cols-7 gap-px p-3">
					{#each CALENDAR_SKELETON_CELLS as cell (cell)}
						<Skeleton class="h-20 w-full" />
					{/each}
				</div>
			{:else if data.monthRef}
				<DeadlineCalendar
					monthRef={data.monthRef}
					applications={data.calendar.applications}
					tasks={data.calendar.tasks}
					users={data.users}
					{today}
					onMonthChange={(m) => state.gotoMonth(m)}
				/>
			{/if}
		{:else}
			<div class="flex flex-col gap-5 p-4 lg:p-5">
				{#if isBusy && data.applications.length === 0}
					{#each SKELETON_CARDS as card (card)}
						<div class="rounded-xl border p-5">
							<Skeleton class="h-5 w-2/5" />
							<Skeleton class="mt-3 h-1 w-full" />
							<Skeleton class="mt-4 h-14 w-full" />
							<Skeleton class="mt-4 h-8 w-3/5" />
						</div>
					{/each}
				{:else if data.applications.length === 0}
					<Empty.Root class="py-16">
						<Empty.Header>
							<Empty.Media variant="icon"><IconTimeline /></Empty.Media>
							<Empty.Title>No cases found</Empty.Title>
							<Empty.Description>
								{hasChips
									? 'No applications match the current search or filters.'
									: 'No applications are assigned to your team yet.'}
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
				{:else}
					{#each data.applications as application (application.application_id)}
						<TimelineCard
							{application}
							tasks={tasksByApp.get(application.application_id) ?? []}
							files={filesByApp.get(application.application_id) ?? []}
							users={data.users}
							assignees={data.assignees}
							{canEdit}
							{canUploadFiles}
							{today}
						/>
					{/each}
				{/if}
			</div>

			{#if data.pagination.totalCount > 0}
				<div class="border-t p-3">
					<PaginationBar
						page={data.pagination.page}
						pageCount={data.pagination.pageCount}
						totalCount={data.pagination.totalCount}
						pageSize={data.pagination.pageSize}
						onNavigate={(p) => state.updateParams({ page: String(p) })}
					/>
				</div>
			{/if}
		{/if}
	</Card.Root>
</div>

<LoadingOverlay open={isNavigatingAway} label="Loading page…" />
