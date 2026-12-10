<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { slide } from 'svelte/transition';
	import type { FileCategory, VaultFileSort, VaultSortColumn } from '../types';
	import { VAULT_SORTABLE_COLUMNS, VAULT_SORT_COLUMN_LABELS } from '../types';
	import {
		IconArrowsSort,
		IconFold,
		IconRefresh,
		IconSearch,
		IconSortAscending,
		IconSortDescending,
		IconFoldUp,
		IconX
	} from '@tabler/icons-svelte';

	interface Props {
		searchQuery: string;
		/** Categories present in the vault, ordered by frequency. */
		categories: FileCategory[];
		counts: Partial<Record<FileCategory, number>>;
		activeCategories: ReadonlySet<FileCategory>;
		sort: VaultFileSort;
		isBusy: boolean;
		allCollapsed: boolean;
		onSearchChange: (query: string) => void;
		onToggleCategory: (category: FileCategory) => void;
		onSortChange: (sort: VaultFileSort) => void;
		onToggleAllSections: (collapse: boolean) => void;
		onClearAll: () => void;
		onRefresh: () => void;
	}

	let {
		searchQuery,
		categories,
		counts,
		activeCategories,
		sort,
		isBusy,
		allCollapsed,
		onSearchChange,
		onToggleCategory,
		onSortChange,
		onToggleAllSections,
		onClearAll,
		onRefresh
	}: Props = $props();

	const sortActive = $derived(sort.column !== 'created_at' || sort.dir !== 'desc');
	const hasChips = $derived(searchQuery.trim() !== '' || activeCategories.size > 0);

	function applySort(column: VaultSortColumn, dir: 'asc' | 'desc'): void {
		onSortChange({ column, dir });
	}
</script>

<div class="flex flex-col gap-0">
	<!-- Toolbar row -->
	<div class="flex flex-wrap items-center gap-2 p-3">
		<!-- Real-time keyword search -->
		<div class="relative min-w-52 flex-1 sm:max-w-md">
			<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
			<Input
				value={searchQuery}
				oninput={(e) => onSearchChange(e.currentTarget.value)}
				type="search"
				placeholder="Search files, applications, or numbers…"
				class="pl-9"
			/>
		</div>

		<!-- Sort popover -->
		<Popover.Root>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="relative">
						<IconArrowsSort data-icon="inline-start" class="size-4" /> Sort
						{#if sortActive}
							<span
								class="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground shadow-xs"
							>
								1
							</span>
						{/if}
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content class="w-72" align="start">
				<div class="flex flex-col gap-3">
					<div class="flex items-center justify-between border-b pb-2">
						<h4 class="text-sm font-semibold">Sort Files</h4>
						{#if sortActive}
							<Button
								variant="ghost"
								size="sm"
								class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
								onclick={() => onSortChange({ column: 'created_at', dir: 'desc' })}
							>
								Reset
							</Button>
						{/if}
					</div>
					<div class="flex flex-col gap-1">
						{#each VAULT_SORTABLE_COLUMNS as column (column)}
							{@const active = sort.column === column}
							<div class="flex items-center gap-2">
								<span
									class="flex-1 truncate text-sm {active
										? 'font-semibold text-foreground'
										: 'font-medium text-muted-foreground'}"
								>
									{VAULT_SORT_COLUMN_LABELS[column]}
								</span>
								<Button
									variant={active && sort.dir === 'asc' ? 'secondary' : 'ghost'}
									size="icon"
									class="size-7"
									aria-label="Sort {VAULT_SORT_COLUMN_LABELS[column]} ascending"
									onclick={() => applySort(column, 'asc')}
								>
									<IconSortAscending class="size-4" />
								</Button>
								<Button
									variant={active && sort.dir === 'desc' ? 'secondary' : 'ghost'}
									size="icon"
									class="size-7"
									aria-label="Sort {VAULT_SORT_COLUMN_LABELS[column]} descending"
									onclick={() => applySort(column, 'desc')}
								>
									<IconSortDescending class="size-4" />
								</Button>
							</div>
						{/each}
					</div>
				</div>
			</Popover.Content>
		</Popover.Root>

		<!-- Expand / collapse all + refresh -->
		<div class="ms-auto flex items-center gap-1.5">
			<Button
				variant="outline"
				size="icon"
				onclick={() => onToggleAllSections(!allCollapsed)}
				aria-label={allCollapsed ? 'Expand all sections' : 'Collapse all sections'}
				title={allCollapsed ? 'Expand all sections' : 'Collapse all sections'}
			>
				{#if allCollapsed}
					<IconFoldUp class="size-4" />
				{:else}
					<IconFold class="size-4" />
				{/if}
			</Button>
			<Button
				variant="outline"
				size="icon"
				disabled={isBusy}
				onclick={onRefresh}
				aria-label="Refresh files"
			>
				<IconRefresh class={isBusy ? 'animate-spin' : ''} />
			</Button>
		</div>
	</div>

	<!-- Category filter chips (multi-select, counts) -->
	{#if categories.length > 0}
		<div class="flex flex-wrap items-center gap-1.5 border-t px-3 py-2">
			<span class="me-1 text-xs font-medium text-muted-foreground">Category:</span>
			{#each categories as category (category)}
				{@const active = activeCategories.has(category)}
				<button
					type="button"
					onclick={() => onToggleCategory(category)}
					aria-pressed={active}
					class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors {active
						? 'border-primary/30 bg-primary/10 text-primary'
						: 'border-border/70 bg-background text-muted-foreground hover:border-border hover:text-foreground'}"
				>
					{category}
					<span
						class="flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-bold {active
							? 'bg-primary/15 text-primary'
							: 'bg-muted text-muted-foreground'}"
					>
						{counts[category] ?? 0}
					</span>
				</button>
			{/each}
		</div>
	{/if}

	<!-- Active filter summary -->
	{#if hasChips}
		<div
			class="flex flex-wrap items-center gap-2 border-t px-3 py-2"
			transition:slide|local={{ duration: 150 }}
		>
			<span class="text-xs font-medium text-muted-foreground">Active:</span>
			{#if searchQuery.trim() !== ''}
				<span
					class="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary"
				>
					Search: "{searchQuery.trim()}"
					<button
						onclick={() => onSearchChange('')}
						class="rounded-full p-0.5 transition-colors hover:bg-primary/20"
						aria-label="Clear search filter"
					>
						<IconX class="size-3" />
					</button>
				</span>
			{/if}
			{#each [...activeCategories] as category (category)}
				<span
					class="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary"
				>
					{category}
					<button
						onclick={() => onToggleCategory(category)}
						class="rounded-full p-0.5 transition-colors hover:bg-primary/20"
						aria-label="Remove {category} filter"
					>
						<IconX class="size-3" />
					</button>
				</span>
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
