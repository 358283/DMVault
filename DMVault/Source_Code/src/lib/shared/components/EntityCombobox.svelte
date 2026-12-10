<script lang="ts" generics="T">
	import { fuzzyFilter } from '$lib/utils/fuzzy';
	import { IconCheck, IconChevronDown, IconSearch, IconX } from '@tabler/icons-svelte';
	import type { Snippet } from 'svelte';

	/**
	 * Generic searchable combobox (autocomplete) for large option sets.
	 * Fuzzy-filters across caller-supplied fields, full keyboard navigation
	 * (↑/↓/Enter/Escape), and snippet-driven option/trigger rendering so each
	 * picker can show rich two-line rows (name + TIN, title + app #, …).
	 */
	interface Props {
		items: readonly T[];
		/** Currently selected key ('' = nothing selected). */
		value: string;
		keyFn: (item: T) => string;
		/** Fields the fuzzy search matches against (name, TIN, email, …). */
		filterFields: (item: T) => (string | null | undefined)[];
		option: Snippet<[T]>;
		selected: Snippet<[T]>;
		placeholder?: string;
		searchPlaceholder?: string;
		emptyText?: string;
		disabled?: boolean;
		invalid?: boolean;
		id?: string;
		onSelect?: (item: T | null) => void;
	}

	let {
		items,
		value = $bindable(''),
		keyFn,
		filterFields,
		option,
		selected,
		placeholder = 'Select…',
		searchPlaceholder = 'Search…',
		emptyText = 'No results found.',
		disabled = false,
		invalid = false,
		id,
		onSelect
	}: Props = $props();

	let open = $state(false);
	let query = $state('');
	let activeIndex = $state(0);
	let searchInput = $state<HTMLInputElement | null>(null);
	let listEl = $state<HTMLUListElement | null>(null);

	const selectedItem = $derived(items.find((item) => keyFn(item) === value) ?? null);
	const filtered = $derived(fuzzyFilter(items, query, filterFields));

	// Focus the search box as soon as the popover opens.
	$effect(() => {
		if (open && searchInput) searchInput.focus();
	});

	function openDropdown(): void {
		if (disabled) return;
		open = true;
		query = '';
	}

	function closeDropdown(): void {
		open = false;
		query = '';
	}

	function choose(item: T): void {
		value = keyFn(item);
		onSelect?.(item);
		closeDropdown();
	}

	function clearSelection(e: MouseEvent): void {
		e.stopPropagation();
		value = '';
		onSelect?.(null);
	}

	function scrollActiveIntoView(): void {
		const el = listEl?.querySelector('[data-active="true"]');
		el?.scrollIntoView({ block: 'nearest' });
	}

	function handleSearchKeydown(e: KeyboardEvent): void {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			activeIndex = Math.min(activeIndex + 1, filtered.length - 1);
			scrollActiveIntoView();
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			activeIndex = Math.max(activeIndex - 1, 0);
			scrollActiveIntoView();
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const item = filtered[activeIndex];
			if (item) choose(item);
		} else if (e.key === 'Escape') {
			closeDropdown();
		}
	}

	function handleTriggerKeydown(e: KeyboardEvent): void {
		if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
			e.preventDefault();
			openDropdown();
		}
	}
</script>

<div class="relative w-full">
	<!-- Trigger -->
	<button
		{id}
		type="button"
		class="flex h-9 w-full items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-1 text-sm shadow-xs transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50
			{invalid ? 'border-destructive' : 'border-input'}"
		onclick={() => (open ? closeDropdown() : openDropdown())}
		onkeydown={handleTriggerKeydown}
		aria-haspopup="listbox"
		aria-expanded={open}
		{disabled}
	>
		<span class="min-w-0 flex-1 truncate text-left">
			{#if selectedItem}
				{@render selected(selectedItem)}
			{:else}
				<span class="text-muted-foreground">{placeholder}</span>
			{/if}
		</span>
		{#if selectedItem && !disabled}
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

	<!-- Dropdown -->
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
						placeholder={searchPlaceholder}
						class="h-8 w-full rounded-sm border border-input bg-transparent pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring"
						bind:value={query}
						oninput={() => (activeIndex = 0)}
						onkeydown={handleSearchKeydown}
						aria-label={searchPlaceholder}
						autocomplete="off"
					/>
				</div>
			</div>

			<ul class="max-h-60 overflow-y-auto py-1" role="listbox" bind:this={listEl}>
				{#each filtered as item, i (keyFn(item))}
					{@const isSelected = keyFn(item) === value}
					<li role="option" aria-selected={isSelected} data-active={i === activeIndex}>
						<button
							type="button"
							class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors
								{i === activeIndex ? 'bg-accent' : ''} {isSelected ? 'font-medium' : ''}"
							onclick={() => choose(item)}
							onmouseenter={() => (activeIndex = i)}
						>
							<span class="min-w-0 flex-1">{@render option(item)}</span>
							{#if isSelected}
								<IconCheck class="size-4 shrink-0 text-primary" />
							{/if}
						</button>
					</li>
				{/each}
				{#if filtered.length === 0}
					<li class="px-3 py-4 text-center text-sm text-muted-foreground">{emptyText}</li>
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
