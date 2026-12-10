<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import TimelineSortMenu from './TimelineSort.svelte';
	import { APPLICATION_STATUS } from '$lib/features/applications/types';
	import {
		serializeTimelineSorts,
		type TimelineSort,
		type TimelineStatusFilter,
		type TimelineView
	} from '../types';
	import {
		IconCalendar,
		IconFilter,
		IconList,
		IconRefresh,
		IconSearch,
		IconUsersGroup
	} from '@tabler/icons-svelte';

	/** Issue 1 + 2: search, status pills, team filter, sort, view toggle, refresh. */
	interface Props {
		searchDraft: string;
		status: TimelineStatusFilter;
		overdueCount: number;
		team: string | 'all';
		teamRoles: string[];
		showTeamFilter: boolean;
		sorts: TimelineSort[];
		view: TimelineView;
		isBusy: boolean;
		onSearch: (value: string) => void;
		onStatusChange: (value: TimelineStatusFilter) => void;
		onTeamChange: (value: string) => void;
		onSortsChange: (sorts: TimelineSort[]) => void;
		onViewChange: (view: TimelineView) => void;
		onRefresh: () => void;
	}

	let {
		searchDraft,
		status,
		overdueCount,
		team,
		teamRoles,
		showTeamFilter,
		sorts,
		view,
		isBusy,
		onSearch,
		onStatusChange,
		onTeamChange,
		onSortsChange,
		onViewChange,
		onRefresh
	}: Props = $props();

	const sortCount = $derived(serializeTimelineSorts(sorts) === null ? 0 : sorts.length);
	const teamLabel = $derived(team === 'all' ? 'All Teams' : team);
	const activeFilterCount = $derived(team !== 'all' ? 1 : 0);
</script>

{#snippet pill(value: TimelineStatusFilter, label: string, destructive = false, count = -1)}
	{@const active = status === value}
	<button
		type="button"
		class="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors {active
			? destructive
				? 'border-destructive/40 bg-destructive/10 text-destructive'
				: 'border-primary/30 bg-primary/10 text-primary'
			: 'border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'}"
		aria-pressed={active}
		onclick={() => onStatusChange(value)}
	>
		{label}
		{#if count >= 0}
			<span
				class="rounded-full px-1.5 text-[10px] font-bold {active && destructive
					? 'bg-destructive/20'
					: 'bg-muted'}"
			>
				{count}
			</span>
		{/if}
	</button>
{/snippet}

<div class="flex flex-wrap items-center gap-2 border-b p-3">
	<!-- Live search -->
	<div class="relative min-w-52 flex-1 sm:max-w-sm">
		<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
		<Input
			value={searchDraft}
			oninput={(e) => onSearch(e.currentTarget.value)}
			type="search"
			placeholder="Search title, app #, or client…"
			maxlength={100}
			class="pl-9"
		/>
	</div>

	<!-- Filters popover (matches the files/ toolbar pattern) -->
	{#if showTeamFilter}
		<Popover.Root>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="relative">
						<IconFilter data-icon="inline-start" /> Filters
						{#if activeFilterCount > 0}
							<span
								class="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-bold text-primary-foreground shadow-xs"
							>
								{activeFilterCount}
							</span>
						{/if}
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content class="w-80" align="start">
				<div class="flex flex-col gap-4">
					<div class="flex items-center justify-between border-b pb-2">
						<h4 class="text-sm font-semibold">Filter Applications</h4>
						{#if activeFilterCount > 0}
							<Button
								variant="ghost"
								size="sm"
								class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
								onclick={() => onTeamChange('all')}
							>
								Clear all
							</Button>
						{/if}
					</div>

					<div class="flex flex-col gap-2">
						<Label for="team-filter" class="text-xs text-muted-foreground">Team</Label>
						<Select.Root type="single" value={team} onValueChange={(v) => onTeamChange(v)}>
							<Select.Trigger id="team-filter" class="w-full">
								<span class="flex items-center gap-2 truncate">
									<IconUsersGroup class="size-4 shrink-0 text-muted-foreground" />
									{teamLabel}
								</span>
							</Select.Trigger>
							<Select.Content>
								<Select.Item value="all" label="All Teams">All Teams</Select.Item>
								{#each teamRoles as role (role)}
									<Select.Item value={role} label={role}>{role}</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
			</Popover.Content>
		</Popover.Root>
	{/if}

	<TimelineSortMenu {sorts} activeCount={sortCount} {onSortsChange} />

	<!-- Refresh + view toggle pinned to the right edge -->
	<div class="ms-auto flex items-center gap-1.5">
		<Button
			variant="outline"
			size="icon"
			disabled={isBusy}
			onclick={onRefresh}
			aria-label="Refresh timeline"
		>
			<IconRefresh class={isBusy ? 'animate-spin' : ''} />
		</Button>

		<!-- Issue 2: List ⇄ Calendar toggle (rightmost) -->
		<div class="inline-flex items-center rounded-lg border p-0.5" role="group" aria-label="View">
			<button
				type="button"
				class="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors {view ===
				'list'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
				aria-pressed={view === 'list'}
				onclick={() => onViewChange('list')}
			>
				<IconList class="size-3.5" /> List
			</button>
			<button
				type="button"
				class="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors {view ===
				'calendar'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
				aria-pressed={view === 'calendar'}
				onclick={() => onViewChange('calendar')}
			>
				<IconCalendar class="size-3.5" /> Calendar
			</button>
		</div>
	</div>
</div>

<!-- Quick-filter status pills -->
<div class="flex items-center gap-1.5 overflow-x-auto border-b px-3 py-2.5">
	{@render pill('all', 'All')}
	{@render pill('overdue', 'Overdue', true, overdueCount)}
	{#each APPLICATION_STATUS as option (option)}
		{@render pill(option, option)}
	{/each}
</div>
