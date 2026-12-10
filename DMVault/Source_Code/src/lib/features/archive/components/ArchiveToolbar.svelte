<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { cn } from '$lib/shadcn/utils.js';
	import {
		IconArrowsSort,
		IconRefresh,
		IconSearch,
		IconSortAscending,
		IconSortDescending
	} from '@tabler/icons-svelte';
	import {
		ARCHIVE_CATEGORY_LABELS,
		ARCHIVE_SORTABLE_COLUMN_LABELS,
		type ArchiveCategoryFilter,
		type ArchiveSortRule
	} from '../types';

	interface Props {
		searchQuery: string;
		category: ArchiveCategoryFilter;
		categoryCounts: Record<ArchiveCategoryFilter, number>;
		sortRules: ArchiveSortRule[];
		refreshing: boolean;
		onSearch: (query: string) => void;
		onCategoryChange: (category: ArchiveCategoryFilter) => void;
		onToggleSort: (column: ArchiveSortRule['column'], direction: 'asc' | 'desc') => void;
		onClearSort: () => void;
		onRefresh: () => void;
	}

	let {
		searchQuery,
		category,
		categoryCounts,
		sortRules,
		refreshing,
		onSearch,
		onCategoryChange,
		onToggleSort,
		onClearSort,
		onRefresh
	}: Props = $props();

	const categories: ArchiveCategoryFilter[] = ['all', 'expiring', 'client', 'application', 'file'];
	const sortColumns: ArchiveSortRule['column'][] = [
		'days_remaining',
		'archived_at',
		'name',
		'type'
	];

	function ruleFor(column: ArchiveSortRule['column']): ArchiveSortRule | undefined {
		return sortRules.find((r) => r.column === column);
	}
</script>

<div class="flex flex-col gap-3 border-b p-3">
	<div class="flex flex-wrap items-center gap-2">
		<div class="relative min-w-52 flex-1 sm:max-w-sm">
			<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
			<Input
				value={searchQuery}
				oninput={(e) => onSearch(e.currentTarget.value)}
				type="search"
				placeholder="Search name, client, application…"
				class="pl-9"
			/>
		</div>

		<Popover.Root>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="relative">
						<IconArrowsSort data-icon="inline-start" /> Sort
						{#if sortRules.length > 0}
							<span
								class="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-bold text-primary-foreground shadow-sm"
							>
								{sortRules.length}
							</span>
						{/if}
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content class="w-80" align="start">
				<div class="flex flex-col gap-4">
					<div class="flex items-center justify-between border-b pb-2">
						<h4 class="text-sm font-semibold">Sort Archived Items</h4>
						{#if sortRules.length > 0}
							<Button
								variant="ghost"
								size="sm"
								class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
								onclick={onClearSort}
							>
								Clear
							</Button>
						{/if}
					</div>

					<div class="flex flex-col gap-1">
						{#each sortColumns as column (column)}
							{@const rule = ruleFor(column)}
							<div class="flex items-center gap-2">
								<span class="flex-1 truncate text-sm font-medium">
									{ARCHIVE_SORTABLE_COLUMN_LABELS[column]}
									{#if rule && sortRules.length > 1}
										<span class="text-xs text-muted-foreground">
											· {sortRules.indexOf(rule) + 1}
										</span>
									{/if}
								</span>
								<div class="flex items-center gap-0.5">
									<Button
										variant={rule?.direction === 'asc' ? 'secondary' : 'ghost'}
										size="icon"
										class="size-7"
										aria-label="Sort {ARCHIVE_SORTABLE_COLUMN_LABELS[column]} ascending"
										aria-pressed={rule?.direction === 'asc'}
										onclick={() => onToggleSort(column, 'asc')}
									>
										<IconSortAscending
											class={cn('size-4', rule?.direction === 'asc' && 'text-primary')}
										/>
									</Button>
									<Button
										variant={rule?.direction === 'desc' ? 'secondary' : 'ghost'}
										size="icon"
										class="size-7"
										aria-label="Sort {ARCHIVE_SORTABLE_COLUMN_LABELS[column]} descending"
										aria-pressed={rule?.direction === 'desc'}
										onclick={() => onToggleSort(column, 'desc')}
									>
										<IconSortDescending
											class={cn('size-4', rule?.direction === 'desc' && 'text-primary')}
										/>
									</Button>
								</div>
							</div>
						{/each}
					</div>

					<p class="border-t pt-2 text-xs text-muted-foreground">
						Rules apply in pick order; picking the same direction again removes the rule.
					</p>
				</div>
			</Popover.Content>
		</Popover.Root>

		<Button
			variant="outline"
			size="icon"
			class="ms-auto"
			disabled={refreshing}
			onclick={onRefresh}
			aria-label="Refresh archived items"
		>
			<IconRefresh class={refreshing ? 'animate-spin' : ''} />
		</Button>
	</div>

	<!-- Category chips -->
	<div class="flex flex-wrap items-center gap-1.5">
		{#each categories as c (c)}
			{@const active = category === c}
			<button
				type="button"
				onclick={() => onCategoryChange(c)}
				class={cn(
					'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
					active
						? 'border-primary/30 bg-primary/10 text-primary'
						: 'border-border bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
					c === 'expiring' &&
						!active &&
						categoryCounts.expiring > 0 &&
						'border-amber-500/40 text-amber-600 hover:bg-amber-500/10 dark:text-amber-400'
				)}
				aria-pressed={active}
			>
				{ARCHIVE_CATEGORY_LABELS[c]}
				<span
					class={cn(
						'rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums',
						active ? 'bg-primary/15' : 'bg-muted'
					)}
				>
					{categoryCounts[c]}
				</span>
			</button>
		{/each}
	</div>
</div>
