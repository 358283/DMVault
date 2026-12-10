<script lang="ts">
	import type { PageProps } from './$types';
	import { AuditLogsPageState } from './page.svelte';
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Button } from '$lib/shadcn/components/ui/button';
	import AuditLogStatCards from '$lib/features/audit-logs/components/AuditLogStatCards.svelte';
	import AuditLogToolbar from '$lib/features/audit-logs/components/AuditLogToolbar.svelte';
	import AuditLogFilterChips from '$lib/features/audit-logs/components/AuditLogFilterChips.svelte';
	import AuditLogTable from '$lib/features/audit-logs/components/AuditLogTable.svelte';
	import AuditLogDetailsSheet from '$lib/features/audit-logs/components/AuditLogDetailsSheet.svelte';
	import PaginationBar from '$lib/shared/components/PaginationBar.svelte';
	import { navigating } from '$app/state';
	import { slide } from 'svelte/transition';
	import { untrack } from 'svelte';
	import { IconRefresh } from '@tabler/icons-svelte';
	import { AUDIT_ACTOR_SYSTEM, serializeAuditSorts } from '$lib/features/audit-logs/types';

	let { data }: PageProps = $props();

	const state = new AuditLogsPageState(untrack(() => data.filters.search));

	$effect(() => {
		state.searchDraft = data.filters.search;
	});

	// Realtime: subscribe on mount, tear down on destroy (browser-only).
	$effect(() => {
		state.initRealtime();
		return () => state.destroyRealtime();
	});

	const isBusy = $derived(navigating.to !== null || state.refreshing);
	const pageCount = $derived(Math.max(1, Math.ceil(data.totalCount / data.pageSize)));
	const filters = $derived(data.filters);
	const sorts = $derived(filters.sorts);
	const severities = $derived(filters.severities);
	const eventTypes = $derived(filters.eventTypes);
	const actors = $derived(filters.actors);

	/** Value selections held by the Filters panel (drives its badge). */
	const activeFilterCount = $derived(severities.length + eventTypes.length + actors.length);
	const sortCount = $derived(serializeAuditSorts(sorts) === null ? 0 : sorts.length);
	const hasChips = $derived(
		activeFilterCount > 0 ||
			filters.search.trim() !== '' ||
			filters.from !== '' ||
			filters.to !== '' ||
			sortCount > 0
	);

	/**
	 * actor_id (or the `system` sentinel) -> display label. The Actor column and
	 * details sheet render from this, NOT the `user_profiles` embed: that embed
	 * resolves through `api.user_profiles` (filters `is_active = true`), so
	 * archived actors lost their profile row and rendered as "System". This
	 * vocabulary is the trail's own (`api.list_audit_actors`), which includes
	 * archived actors and falls back to the email for nameless profiles.
	 */
	const actorNames = $derived.by(() => {
		const names: Record<string, string> = { [AUDIT_ACTOR_SYSTEM]: 'System' };
		for (const option of data.actorOptions) {
			if (option.actor_id) names[option.actor_id] = option.full_name || 'Unknown user';
		}
		return names;
	});
</script>

<div class="mx-auto w-full max-w-7xl p-6">
	<div class="flex flex-col gap-6">
		<div class="flex flex-col gap-1">
			<div class="flex items-center gap-3">
				<h2 class="font-heading text-2xl font-bold tracking-tight">Audit Logs</h2>
				{#if state.live}
					<span
						class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400"
					>
						<span class="relative flex size-2">
							<span
								class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"
							></span>
							<span class="relative inline-flex size-2 rounded-full bg-emerald-500"></span>
						</span>
						Live
					</span>
				{/if}
			</div>
			<p class="text-sm text-muted-foreground">
				Security and activity trail across all system events
			</p>
		</div>

		<AuditLogStatCards stats={data.stats} />

		<Card.Root class="gap-0 overflow-hidden py-0">
			<AuditLogToolbar
				searchDraft={state.searchDraft}
				{severities}
				{eventTypes}
				{actors}
				from={filters.from}
				to={filters.to}
				eventTypeOptions={data.eventTypeOptions}
				actorOptions={data.actorOptions}
				{sorts}
				{activeFilterCount}
				activeSortCount={sortCount}
				{isBusy}
				onSearch={(v) => state.queueSearch(v)}
				onFiltersChange={(updates) => state.updateParams(updates)}
				onSortsChange={(s) => state.updateParams({ sort: serializeAuditSorts(s) })}
				onRefresh={() => state.handleRefresh()}
			/>

			{#if hasChips}
				<AuditLogFilterChips
					search={filters.search}
					{severities}
					{eventTypes}
					{actors}
					from={filters.from}
					to={filters.to}
					{sorts}
					actorLabels={actorNames}
					onChange={(updates) => state.updateParams(updates)}
					onRemoveSearch={() => {
						state.searchDraft = '';
						state.updateParams({ q: null });
					}}
					onResetAll={() => state.clearFilters()}
				/>
			{/if}

			{#if state.newEvents > 0}
				<div
					class="flex justify-center border-b bg-primary/5 px-3 py-2"
					transition:slide|local={{ duration: 150 }}
				>
					<Button
						variant="ghost"
						size="sm"
						class="h-7 gap-1.5 px-3 text-xs font-semibold text-primary hover:text-primary"
						onclick={() => state.handleRefresh()}
					>
						<IconRefresh class="size-3.5" />
						{state.newEvents} new {state.newEvents === 1 ? 'event' : 'events'}. Refresh
					</Button>
				</div>
			{/if}

			<AuditLogTable
				logs={data.logs}
				error={data.error}
				{isBusy}
				hasFilters={hasChips}
				{actorNames}
				onViewDetails={(log) => state.openDetails(log)}
				onRefresh={() => state.handleRefresh()}
			/>

			{#if !data.error && data.totalCount > 0}
				<div class="border-t p-3">
					<PaginationBar
						page={data.page}
						{pageCount}
						totalCount={data.totalCount}
						pageSize={data.pageSize}
						itemLabel="log entry"
						itemLabelPlural="log entries"
						onNavigate={(p) => state.updateParams({ page: String(p) })}
					/>
				</div>
			{/if}
		</Card.Root>
	</div>
</div>

<AuditLogDetailsSheet
	log={state.selectedLog}
	bind:open={state.sheetOpen}
	{actorNames}
	canBlockIp={data.canBlockIp}
	blockedIps={data.blockedIps}
	canViewUsers={data.canViewUsers}
/>
