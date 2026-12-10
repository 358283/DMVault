<script lang="ts">
	import {
		IconAlertCircle,
		IconCheck,
		IconChevronDown,
		IconSearch,
		IconX
	} from '@tabler/icons-svelte';
	import { untrack } from 'svelte';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import {
		REPORT_CLIENT_PICKER_MIN_TERM,
		ReportClientSearchResponseSchema,
		type ReportClientOption
	} from '../types';

	/**
	 * Searchable client picker for the Client Report. Searches
	 * `GET /api/reports/clients` after a 300 ms debounce, drops stale
	 * responses with an AbortController, and keeps the selected client visible
	 * locally while the report reloads.
	 */
	interface Props {
		/** Currently selected client (from the loaded report, when available). */
		selected: ReportClientOption | null;
		/** Client id in the URL - used to clear a stale local selection. */
		selectedId: string | null;
		onSelect: (client: ReportClientOption | null) => void;
		/** Search debounce; overridable for tests. */
		debounceMs?: number;
	}

	let { selected, selectedId, onSelect, debounceMs = 300 }: Props = $props();

	let open = $state(false);
	let query = $state('');
	let results = $state.raw<ReportClientOption[]>([]);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let activeIndex = $state(0);
	let searchInput = $state<HTMLInputElement | null>(null);
	let listEl = $state<HTMLUListElement | null>(null);
	let current = $state<ReportClientOption | null>(untrack(() => selected));
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	let abort: AbortController | null = null;

	const canSearch = $derived(query.trim().length >= REPORT_CLIENT_PICKER_MIN_TERM);

	// The report payload is the source of truth for the selected client, but a
	// local choice must survive the navigation gap (keep it while the URL id
	// already matches).
	$effect(() => {
		const next = selected;
		const nextId = selectedId;
		if (next) {
			current = next;
			return;
		}
		if (!nextId) {
			current = null;
			return;
		}
		if (untrack(() => current?.client_id) !== nextId) current = null;
	});

	// Focus the search box as soon as the popover opens.
	$effect(() => {
		if (open && searchInput) searchInput.focus();
	});

	// Cancel pending work on destroy.
	$effect(() => () => {
		clearTimeout(searchTimer);
		abort?.abort();
	});

	function openDropdown(): void {
		open = true;
		query = '';
		results = [];
		error = null;
		loading = false;
		activeIndex = 0;
	}

	function closeDropdown(): void {
		open = false;
		query = '';
		results = [];
		error = null;
		loading = false;
		activeIndex = 0;
		clearTimeout(searchTimer);
		abort?.abort();
		abort = null;
	}

	function choose(client: ReportClientOption): void {
		current = client;
		onSelect(client);
		closeDropdown();
	}

	function clearSelection(e: MouseEvent): void {
		e.stopPropagation();
		current = null;
		onSelect(null);
	}

	async function runSearch(term: string): Promise<void> {
		abort?.abort();
		const controller = new AbortController();
		abort = controller;
		loading = true;
		error = null;

		try {
			const res = await fetch(`/api/reports/clients?q=${encodeURIComponent(term)}`, {
				signal: controller.signal
			});
			if (controller.signal.aborted) return;

			if (!res.ok) {
				const payload = (await res.json().catch(() => null)) as { error?: string } | null;
				error = payload?.error ?? 'Could not load clients. Please try again.';
				results = [];
				return;
			}

			const parsed = ReportClientSearchResponseSchema.safeParse(await res.json());
			if (controller.signal.aborted) return;
			if (!parsed.success) {
				console.error('Unexpected client search response:', parsed.error);
				error = 'Could not load clients. Please try again.';
				results = [];
				return;
			}

			results = parsed.data.clients;
			activeIndex = 0;
		} catch (err) {
			if (controller.signal.aborted) return;
			console.error('Client search failed:', err);
			error = 'Could not load clients. Please try again.';
			results = [];
		} finally {
			if (!controller.signal.aborted) loading = false;
		}
	}

	/** Debounced search-as-you-type. */
	function scheduleSearch(): void {
		clearTimeout(searchTimer);
		abort?.abort();
		abort = null;
		results = [];
		error = null;
		activeIndex = 0;

		if (!canSearch) {
			loading = false;
			return;
		}

		loading = true;
		const term = query.trim();
		searchTimer = setTimeout(() => void runSearch(term), debounceMs);
	}

	function retry(): void {
		clearTimeout(searchTimer);
		if (canSearch) void runSearch(query.trim());
	}

	function scrollActiveIntoView(): void {
		listEl?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
	}

	function handleTriggerKeydown(e: KeyboardEvent): void {
		if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
			e.preventDefault();
			openDropdown();
		}
	}

	function handleSearchKeydown(e: KeyboardEvent): void {
		if (e.key === 'Escape') {
			closeDropdown();
			return;
		}
		if (loading || error || results.length === 0) return;

		if (e.key === 'ArrowDown') {
			e.preventDefault();
			activeIndex = Math.min(activeIndex + 1, results.length - 1);
			scrollActiveIntoView();
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			activeIndex = Math.max(activeIndex - 1, 0);
			scrollActiveIntoView();
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const client = results[activeIndex];
			if (client) choose(client);
		}
	}
</script>

{#snippet selectedClient(client: ReportClientOption)}
	<span class="flex min-w-0 items-center gap-2">
		<span class="truncate">{getClientDisplayName(client)}</span>
		<Badge variant="secondary" class="shrink-0 text-[10px]">
			{client.is_individual ? 'Individual' : 'Company'}
		</Badge>
	</span>
{/snippet}

{#snippet clientOption(client: ReportClientOption)}
	<span class="flex min-w-0 flex-col gap-0.5">
		<span class="flex min-w-0 items-center gap-2">
			<span class="truncate">{getClientDisplayName(client)}</span>
			<Badge variant="outline" class="shrink-0 text-[10px]">
				{client.is_individual ? 'Individual' : 'Company'}
			</Badge>
			{#if client.tin}
				<Badge variant="secondary" class="shrink-0 font-mono text-[10px]">{client.tin}</Badge>
			{/if}
		</span>
		{#if client.email}
			<span class="truncate text-xs text-muted-foreground">{client.email}</span>
		{/if}
	</span>
{/snippet}

<div class="relative w-full">
	<button
		id="report-client-picker"
		type="button"
		class="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
		onclick={() => (open ? closeDropdown() : openDropdown())}
		onkeydown={handleTriggerKeydown}
		aria-haspopup="listbox"
		aria-expanded={open}
	>
		<span class="min-w-0 flex-1 truncate text-left">
			{#if current}
				{@render selectedClient(current)}
			{:else}
				<span class="text-muted-foreground">Select a client…</span>
			{/if}
		</span>
		{#if current}
			<span
				role="button"
				tabindex="-1"
				class="shrink-0 rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
				aria-label="Clear selection"
				onclick={clearSelection}
				onkeydown={(e) => e.stopPropagation()}
			>
				<IconX class="size-3.5" />
			</span>
		{/if}
		<IconChevronDown
			class="size-4 shrink-0 text-muted-foreground transition-transform {open ? 'rotate-180' : ''}"
		/>
	</button>

	{#if open}
		<div
			class="absolute top-full left-0 z-50 mt-1 flex w-full flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
		>
			<div class="shrink-0 border-b border-border p-2">
				<div class="relative">
					<IconSearch
						class="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
					/>
					<input
						bind:this={searchInput}
						type="text"
						placeholder="Search name, TIN, or email…"
						class="h-8 w-full rounded-sm border border-input bg-transparent pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring"
						value={query}
						oninput={(e) => {
							query = e.currentTarget.value;
							scheduleSearch();
						}}
						onkeydown={handleSearchKeydown}
						aria-label="Search clients"
						autocomplete="off"
					/>
				</div>
			</div>

			<ul class="max-h-60 overflow-y-auto py-1" role="listbox" bind:this={listEl}>
				{#if loading}
					<li role="presentation" class="flex items-center justify-center gap-2 px-3 py-4">
						<Spinner class="size-4" />
						<span class="text-sm text-muted-foreground">Searching…</span>
					</li>
				{:else if error}
					<li role="presentation" class="flex flex-col items-center gap-1 px-3 py-4 text-center">
						<span class="inline-flex items-center gap-1.5 text-sm text-destructive">
							<IconAlertCircle class="size-4" />
							{error}
						</span>
						<button
							type="button"
							class="text-xs font-medium text-primary underline-offset-4 hover:underline"
							onclick={retry}
						>
							Retry
						</button>
					</li>
				{:else if !canSearch}
					<li role="presentation" class="px-3 py-4 text-center text-sm text-muted-foreground">
						Type at least {REPORT_CLIENT_PICKER_MIN_TERM} characters to search clients.
					</li>
				{:else if results.length === 0}
					<li role="presentation" class="px-3 py-4 text-center text-sm text-muted-foreground">
						No clients match your search.
					</li>
				{:else}
					{#each results as client, i (client.client_id)}
						{@const isSelected = current?.client_id === client.client_id}
						<li role="option" aria-selected={isSelected} data-active={i === activeIndex}>
							<button
								type="button"
								class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors
									{i === activeIndex ? 'bg-accent' : ''} {isSelected ? 'font-medium' : ''}"
								onclick={() => choose(client)}
								onmouseenter={() => (activeIndex = i)}
							>
								<span class="min-w-0 flex-1">{@render clientOption(client)}</span>
								{#if isSelected}
									<IconCheck class="size-4 shrink-0 text-primary" />
								{/if}
							</button>
						</li>
					{/each}
				{/if}
			</ul>
		</div>

		<!-- Click-outside overlay -->
		<div
			class="fixed inset-0 z-40"
			role="presentation"
			onclick={closeDropdown}
			onkeydown={() => {}}
		></div>
	{/if}
</div>
