<script lang="ts">
	import { goto } from '$app/navigation';
	import { hasPermission } from '$lib/constants/permissions';
	import { Input } from '$lib/shadcn/components/ui/input';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { cn } from '$lib/shadcn/utils';
	import {
		IconFileDescription,
		IconFolder,
		IconReceipt,
		IconSearch,
		IconUserCog,
		IconUsers,
		type Icon as TablerIcon
	} from '@tabler/icons-svelte';
	import {
		SEARCH_CATEGORIES,
		SEARCH_CATEGORY_LABELS,
		SEARCH_CATEGORY_PERMISSIONS,
		SearchResponseSchema,
		type SearchCategory,
		type SearchFilter,
		type SearchResultItem
	} from '../types';

	/**
	 * Universal search bar for the admin navbar. Debounced lookups against
	 * `GET /api/search`, grouped results with full keyboard navigation
	 * (↑/↓/Enter/Escape, Ctrl/Cmd+K to focus), and a category dropdown on the
	 * right side of the input. Categories the user cannot view are hidden —
	 * the endpoint re-checks them server-side.
	 */
	interface Props {
		permissions: string[];
		/** Extra classes on the root (e.g. `max-w-none` for the full-width mobile row). */
		class?: string;
		/** Focus the input on mount — used by the mobile expandable row. */
		autofocus?: boolean;
		/** Register the global Ctrl/Cmd+K focus shortcut (desktop instance only). */
		shortcut?: boolean;
	}

	let { permissions, class: className, autofocus = false, shortcut = true }: Props = $props();

	const CATEGORY_ICONS: Record<SearchCategory, TablerIcon> = {
		applications: IconFileDescription,
		clients: IconUsers,
		users: IconUserCog,
		invoices: IconReceipt,
		files: IconFolder
	};

	const MIN_TERM_LENGTH = 2;
	const DEBOUNCE_MS = 300;

	let query = $state('');
	let filter = $state<SearchFilter>('all');
	let open = $state(false);
	let loading = $state(false);
	let results = $state<SearchResultItem[]>([]);
	let activeIndex = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);
	let listEl = $state<HTMLUListElement | null>(null);
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	let abort: AbortController | null = null;

	/** Categories the user's permissions unlock (dropdown + section order). */
	const categories = $derived(
		SEARCH_CATEGORIES.filter((category) =>
			hasPermission(permissions, SEARCH_CATEGORY_PERMISSIONS[category])
		)
	);

	interface ResultGroup {
		category: SearchCategory;
		label: string;
		items: SearchResultItem[];
	}

	const groups = $derived.by<ResultGroup[]>(() => {
		const order = filter === 'all' ? categories : [filter];
		return order
			.map((category) => ({
				category,
				label: SEARCH_CATEGORY_LABELS[category],
				items: results.filter((item) => item.type === category)
			}))
			.filter((group) => group.items.length > 0);
	});

	const flatItems = $derived(groups.flatMap((group) => group.items));
	const filterLabel = $derived(filter === 'all' ? 'All' : SEARCH_CATEGORY_LABELS[filter]);
	const placeholder = $derived(
		`Search ${filter === 'all' ? 'everything' : SEARCH_CATEGORY_LABELS[filter].toLowerCase()}…`
	);

	async function runSearch(): Promise<void> {
		const term = query.trim();
		if (term.length < MIN_TERM_LENGTH) {
			results = [];
			loading = false;
			return;
		}

		abort?.abort();
		const controller = new AbortController();
		abort = controller;
		loading = true;

		try {
			const params = new URLSearchParams({ q: term, type: filter });
			const res = await fetch(`/api/search?${params.toString()}`, {
				signal: controller.signal
			});
			if (controller.signal.aborted) return;
			if (!res.ok) {
				console.error('Universal search request failed:', res.status);
				results = [];
				return;
			}
			const parsed = SearchResponseSchema.safeParse(await res.json());
			if (controller.signal.aborted) return;
			results = parsed.success ? parsed.data.results : [];
			activeIndex = 0;
		} catch (err) {
			if (!controller.signal.aborted) {
				console.error('Universal search failed:', err);
				results = [];
			}
		} finally {
			if (!controller.signal.aborted) loading = false;
		}
	}

	/** Debounced search-as-you-type (same 300ms rule as the list pages). */
	function scheduleSearch(): void {
		clearTimeout(searchTimer);
		open = true;
		activeIndex = 0;
		searchTimer = setTimeout(() => void runSearch(), DEBOUNCE_MS);
	}

	function close(): void {
		open = false;
	}

	function selectResult(item: SearchResultItem): void {
		close();
		query = '';
		results = [];
		void goto(item.href);
	}

	function scrollActiveIntoView(): void {
		listEl?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
	}

	function handleKeydown(e: KeyboardEvent): void {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			open = true;
			activeIndex = Math.min(activeIndex + 1, flatItems.length - 1);
			scrollActiveIntoView();
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			activeIndex = Math.max(activeIndex - 1, 0);
			scrollActiveIntoView();
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const item = open ? flatItems[activeIndex] : undefined;
			if (item) selectResult(item);
		} else if (e.key === 'Escape') {
			close();
		}
	}

	function handleFilterChange(value: string): void {
		filter = value as SearchFilter;
		if (query.trim().length >= MIN_TERM_LENGTH) scheduleSearch();
		inputEl?.focus();
	}

	// Ctrl/Cmd+K focuses the search box from anywhere in the admin area.
	$effect(() => {
		if (!shortcut) return;
		function onGlobalKeydown(e: KeyboardEvent): void {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				inputEl?.focus();
				inputEl?.select();
			}
		}
		window.addEventListener('keydown', onGlobalKeydown);
		return () => window.removeEventListener('keydown', onGlobalKeydown);
	});

	// Autofocus (mobile row) + cancel pending work on destroy.
	$effect(() => {
		if (autofocus && inputEl) inputEl.focus();
		return () => {
			clearTimeout(searchTimer);
			abort?.abort();
		};
	});
</script>

{#if categories.length > 0}
	<div class={cn('relative w-full max-w-md', className)}>
		<!-- Composite control: search input + category filter on the right -->
		<div class="flex items-center">
			<div class="relative min-w-0 flex-1">
				<IconSearch
					class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					bind:ref={inputEl}
					type="search"
					value={query}
					{placeholder}
					class="w-full rounded-r-none pr-2 pl-8 [&::-webkit-search-cancel-button]:hidden"
					autocomplete="off"
					aria-label="Universal search"
					aria-expanded={open}
					oninput={(e) => {
						query = e.currentTarget.value;
						scheduleSearch();
					}}
					onfocus={() => {
						if (query.trim().length > 0) open = true;
					}}
					onkeydown={handleKeydown}
				/>
			</div>
			<Select.Root type="single" value={filter} onValueChange={handleFilterChange}>
				<Select.Trigger
					class="w-30 shrink-0 rounded-l-none border-l border-border/60"
					aria-label="Search category"
				>
					{filterLabel}
				</Select.Trigger>
				<Select.Content align="end">
					<Select.Group>
						<Select.Item value="all" label="All" />
						{#each categories as category (category)}
							<Select.Item value={category} label={SEARCH_CATEGORY_LABELS[category]} />
						{/each}
					</Select.Group>
				</Select.Content>
			</Select.Root>
		</div>

		<!-- Results dropdown -->
		{#if open && query.trim().length > 0}
			<div
				class="absolute top-full left-0 z-50 mt-1.5 flex w-full flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
			>
				{#if loading && flatItems.length === 0}
					<div
						class="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground"
					>
						<Spinner class="size-4" /> Searching…
					</div>
				{:else if query.trim().length < MIN_TERM_LENGTH}
					<p class="px-3 py-4 text-center text-sm text-muted-foreground">
						Type at least {MIN_TERM_LENGTH} characters to search.
					</p>
				{:else if flatItems.length === 0}
					<p class="px-3 py-6 text-center text-sm text-muted-foreground">
						No results found for &ldquo;{query.trim()}&rdquo;.
					</p>
				{:else}
					<ul
						class="max-h-80 overflow-y-auto py-1"
						role="listbox"
						aria-label="Search results"
						bind:this={listEl}
					>
						{#each groups as group (group.category)}
							{#if filter === 'all'}
								{@const GroupIcon = CATEGORY_ICONS[group.category]}
								<li
									role="presentation"
									class="flex items-center gap-1.5 px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
								>
									<GroupIcon class="size-3.5" />
									{group.label}
								</li>
							{/if}
							{#each group.items as item (`${item.type}:${item.id}`)}
								{@const index = flatItems.indexOf(item)}
								<li
									role="option"
									aria-selected={index === activeIndex}
									data-active={index === activeIndex}
								>
									<button
										type="button"
										class="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors {index ===
										activeIndex
											? 'bg-accent'
											: ''}"
										onclick={() => selectResult(item)}
										onmouseenter={() => (activeIndex = index)}
									>
										<span class="flex min-w-0 flex-1 flex-col">
											<span class="truncate text-sm font-medium">{item.title}</span>
											{#if item.subtitle}
												<span class="truncate text-xs text-muted-foreground">{item.subtitle}</span>
											{/if}
										</span>
									</button>
								</li>
							{/each}
						{/each}
					</ul>
				{/if}
			</div>

			<!-- Click-outside overlay -->
			<div
				class="fixed inset-0 z-40"
				role="presentation"
				onclick={close}
				onkeydown={() => {}}
			></div>
		{/if}
	</div>
{/if}
