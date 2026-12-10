<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { FileText, AlertOctagon, Search, Eye, CheckCircle2 } from '@lucide/svelte';
	import { formatDueDate, type DashboardCase } from '../types';

	let {
		applications = [],
		onSelectApplication
	}: {
		applications: DashboardCase[];
		onSelectApplication: (app: DashboardCase) => void;
	} = $props();

	let activeTab = $state<'active' | 'overdue'>('overdue');
	let filterText = $state('');

	const activeApps = $derived(applications.filter((a) => !a.is_overdue));
	const overdueApps = $derived(applications.filter((a) => a.is_overdue));

	const displayedApps = $derived(
		(activeTab === 'active' ? activeApps : overdueApps).filter(
			(a) =>
				(a.application_number ?? '').toLowerCase().includes(filterText.toLowerCase()) ||
				a.title.toLowerCase().includes(filterText.toLowerCase()) ||
				a.client_name.toLowerCase().includes(filterText.toLowerCase())
		)
	);
</script>

<Card.Root
	class={`flex h-full flex-col justify-between border-border/80 transition-all duration-200 hover:shadow-md ${
		activeTab === 'overdue'
			? 'border-rose-500/40 bg-gradient-to-br from-card via-card to-rose-500/5'
			: ''
	}`}
>
	<Card.Header class="pb-3">
		<div
			class="flex flex-col justify-between gap-3 border-b border-border/40 pb-3 sm:flex-row sm:items-center"
		>
			<div class="flex items-center gap-2.5">
				<div
					class={`flex size-9 items-center justify-center rounded-lg border transition-colors ${
						activeTab === 'overdue'
							? 'border-rose-500/30 bg-rose-500/15 text-rose-600 dark:text-rose-400'
							: 'border-primary/20 bg-primary/10 text-primary'
					}`}
				>
					{#if activeTab === 'overdue'}
						<AlertOctagon class="size-5 animate-pulse" />
					{:else}
						<FileText class="size-5" />
					{/if}
				</div>

				<div>
					<div class="flex items-center gap-2">
						<Card.Title class="font-heading text-base font-semibold text-foreground">
							{activeTab === 'active' ? 'Active Cases Docket' : 'Overdue Application Cases'}
						</Card.Title>
						<Badge
							class={activeTab === 'overdue'
								? 'border-0 bg-rose-500/20 text-[10px] font-bold text-rose-700 dark:text-rose-300'
								: 'border-0 bg-primary/15 text-[10px] text-primary'}
						>
							{activeTab === 'active'
								? `${activeApps.length} Active Cases`
								: `${overdueApps.length} Urgent Alerts`}
						</Badge>
					</div>
					<p class="text-xs text-muted-foreground">
						{activeTab === 'active'
							? 'Live tracking of active cases and dockets in progress'
							: 'Urgent operational warnings for filings past application deadlines'}
					</p>
				</div>
			</div>

			<div
				class="flex shrink-0 items-center gap-1 self-start rounded-lg border border-border/60 bg-muted/60 p-1 sm:self-auto"
			>
				<button
					type="button"
					onclick={() => {
						activeTab = 'overdue';
						filterText = '';
					}}
					class={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
						activeTab === 'overdue'
							? 'border border-rose-500/40 bg-rose-500/20 text-rose-600 shadow-xs dark:text-rose-400'
							: 'text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400'
					}`}
				>
					<AlertOctagon class="size-3.5" />
					Overdue Cases ({overdueApps.length})
				</button>

				<button
					type="button"
					onclick={() => {
						activeTab = 'active';
						filterText = '';
					}}
					class={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
						activeTab === 'active'
							? 'border border-border/50 bg-card text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					}`}
				>
					<FileText class="size-3.5 text-primary" />
					Active Cases ({activeApps.length})
				</button>
			</div>
		</div>

		<div class="flex flex-col justify-between gap-3 pt-2 sm:flex-row sm:items-center">
			<div class="relative flex-1">
				<Search class="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
				<input
					type="text"
					placeholder={activeTab === 'active'
						? 'Filter active cases or clients...'
						: 'Filter urgent overdue cases...'}
					bind:value={filterText}
					class="w-full rounded-md border border-border/60 bg-muted/40 py-1.5 pr-3 pl-8 text-xs text-foreground transition-all placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
				/>
			</div>

			<span class="shrink-0 font-mono text-xs text-muted-foreground">
				Showing {displayedApps.length}
				{displayedApps.length === 1 ? 'case' : 'cases'}
			</span>
		</div>
	</Card.Header>

	<Card.Content class="space-y-2 pt-0">
		<div class="custom-scrollbar max-h-56 space-y-2 overflow-y-auto pr-1">
			{#if displayedApps.length === 0}
				<div class="py-8 text-center text-xs text-muted-foreground">
					{#if activeTab === 'overdue'}
						<p
							class="flex items-center justify-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400"
						>
							<CheckCircle2 class="size-4" />
							No overdue cases matching filter criteria!
						</p>
					{:else}
						No matching active cases found.
					{/if}
				</div>
			{:else}
				{#each displayedApps as app (app.application_id)}
					<div
						class={`group flex flex-col justify-between gap-2 rounded-lg border p-2.5 transition-all sm:flex-row sm:items-center ${
							app.is_overdue
								? 'border-rose-500/30 bg-rose-500/5 hover:bg-rose-500/10'
								: 'border-border/50 bg-card hover:border-primary/30 hover:bg-muted/50'
						}`}
					>
						<div class="flex min-w-0 items-center gap-3">
							<div class="min-w-0">
								<p class="max-w-xs truncate text-xs font-semibold text-foreground sm:max-w-md">
									{app.title}
								</p>
								<p class="flex items-center gap-2 text-[11px] text-muted-foreground">
									<span>{app.client_name || 'N/A'}</span>
									<span>•</span>
									<span class="font-medium text-foreground">{app.type_name || 'N/A'}</span>
									<span>•</span>
									<span>Team: {app.team_assigned || 'N/A'}</span>
								</p>
							</div>
						</div>

						<div
							class="flex shrink-0 items-center justify-between gap-3 pt-1 sm:justify-end sm:pt-0"
						>
							<div class="text-right">
								<span
									class={`block font-mono text-[11px] font-medium ${
										app.is_overdue
											? 'font-bold text-rose-600 dark:text-rose-400'
											: 'text-muted-foreground'
									}`}
								>
									{app.is_overdue
										? `Overdue: ${formatDueDate(app.deadline)}`
										: `Due: ${formatDueDate(app.deadline)}`}
								</span>
							</div>

							<Button
								size="sm"
								variant={app.is_overdue ? 'destructive' : 'outline'}
								onclick={() => onSelectApplication(app)}
								class="h-7 gap-1 px-2.5 text-[11px] shadow-xs"
							>
								<Eye class="size-3" />
								Inspect
							</Button>
						</div>
					</div>
				{/each}
			{/if}
		</div>
	</Card.Content>
</Card.Root>

<style>
	.custom-scrollbar::-webkit-scrollbar {
		width: 4px;
	}
	.custom-scrollbar::-webkit-scrollbar-track {
		background: transparent;
	}
	.custom-scrollbar::-webkit-scrollbar-thumb {
		background: rgba(150, 150, 150, 0.3);
		border-radius: 4px;
	}
</style>
