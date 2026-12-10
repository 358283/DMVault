<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { slide } from 'svelte/transition';
	import FilesSort from './FilesSort.svelte';
	import {
		SORTABLE_COLUMN_LABELS,
		serializeFolderSorts,
		type FolderSort,
		type SortColumn,
		type TypeFilter,
		type ViewMode
	} from '$lib/features/files/types';
	import {
		IconSearch,
		IconFilter,
		IconLayoutGrid,
		IconList,
		IconX,
		IconRefresh
	} from '@tabler/icons-svelte';

	interface Props {
		searchQuery: string;
		typeFilter: TypeFilter;
		sorts: FolderSort[];
		viewMode: ViewMode;
		onSearchChange: (q: string) => void;
		onTypeFilterChange: (t: TypeFilter) => void;
		onSortsChange: (sorts: FolderSort[]) => void;
		onViewModeChange: (mode: ViewMode) => void;
		onClearAll: () => void;
		onRefresh?: () => void;
		isBusy?: boolean;
	}

	let {
		searchQuery,
		typeFilter,
		sorts,
		viewMode,
		onSearchChange,
		onTypeFilterChange,
		onSortsChange,
		onViewModeChange,
		onClearAll,
		onRefresh,
		isBusy = false
	}: Props = $props();

	const activeFilterCount = $derived(typeFilter !== 'all' ? 1 : 0);
	const activeSortCount = $derived(serializeFolderSorts(sorts) === null ? 0 : sorts.length);
	const hasChips = $derived(
		searchQuery.trim() !== '' || activeFilterCount > 0 || activeSortCount > 0
	);

	const typeLabel = $derived(
		typeFilter === 'company'
			? 'Company Only'
			: typeFilter === 'individual'
				? 'Individual Only'
				: 'All Types'
	);

	function removeSort(column: SortColumn): void {
		onSortsChange(sorts.filter((s) => s.column !== column));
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

<div class="flex flex-col gap-0 border-b">
	<!-- Toolbar row -->
	<div class="flex flex-wrap items-center gap-2 p-3">
		<!-- Search Input -->
		<div class="relative min-w-52 flex-1 sm:max-w-sm">
			<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
			<Input
				value={searchQuery}
				oninput={(e) => onSearchChange(e.currentTarget.value)}
				type="search"
				placeholder="Search client folders by name, email..."
				class="pl-9"
			/>
		</div>

		<!-- Filters Popover -->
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
						<h4 class="text-sm font-semibold">Filter Folders</h4>
						{#if activeFilterCount > 0}
							<Button
								variant="ghost"
								size="sm"
								class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
								onclick={() => onTypeFilterChange('all')}
							>
								Clear all
							</Button>
						{/if}
					</div>

					<div class="flex flex-col gap-2">
						<Label for="type-filter" class="text-xs text-muted-foreground">Entity Type</Label>
						<Select.Root
							type="single"
							value={typeFilter}
							onValueChange={(v: string) => onTypeFilterChange(v as TypeFilter)}
						>
							<Select.Trigger id="type-filter" class="w-full">{typeLabel}</Select.Trigger>
							<Select.Content>
								<Select.Group>
									<Select.Item value="all" label="All Types" />
									<Select.Item value="company" label="Company Only" />
									<Select.Item value="individual" label="Individual Only" />
								</Select.Group>
							</Select.Content>
						</Select.Root>
					</div>
				</div>
			</Popover.Content>
		</Popover.Root>

		<!-- Sort Component -->
		<FilesSort {sorts} activeCount={activeSortCount} {onSortsChange} />

		<!-- Refresh & View Toggle -->
		<div class="ms-auto flex items-center gap-1.5">
			{#if onRefresh}
				<Button
					variant="outline"
					size="icon"
					disabled={isBusy}
					onclick={onRefresh}
					aria-label="Refresh files"
				>
					<IconRefresh class={isBusy ? 'animate-spin' : ''} />
				</Button>
			{/if}
			<div class="flex items-center rounded-lg border border-border/60 bg-muted/30 p-1">
				<button
					type="button"
					onclick={() => onViewModeChange('grid')}
					class="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground {viewMode ===
					'grid'
						? 'bg-card text-foreground shadow-xs'
						: ''}"
					title="Grid View"
					aria-label="Grid View"
				>
					<IconLayoutGrid class="size-4" />
				</button>
				<button
					type="button"
					onclick={() => onViewModeChange('list')}
					class="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground {viewMode ===
					'list'
						? 'bg-card text-foreground shadow-xs'
						: ''}"
					title="List View"
					aria-label="List View"
				>
					<IconList class="size-4" />
				</button>
			</div>
		</div>
	</div>

	<!-- Active filter chips -->
	{#if hasChips}
		<div
			class="flex flex-wrap items-center gap-2 border-t px-3 py-2"
			transition:slide|local={{ duration: 150 }}
		>
			<span class="text-xs font-medium text-muted-foreground">Active:</span>
			{#if searchQuery.trim() !== ''}
				{@render filterChip(
					`Search: "${searchQuery}"`,
					() => onSearchChange(''),
					'Clear search filter'
				)}
			{/if}
			{#if typeFilter !== 'all'}
				{@render filterChip(
					`Type: ${typeFilter === 'company' ? 'Company' : 'Individual'}`,
					() => onTypeFilterChange('all'),
					'Clear type filter'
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
				onclick={onClearAll}
			>
				Reset all
			</Button>
		</div>
	{/if}
</div>
