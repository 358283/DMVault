import { goto } from '$app/navigation';
import { page } from '$app/state';
import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import { cycleArchiveSort, serializeArchiveSorts } from '$lib/features/archive/helpers';
import {
	DEFAULT_ARCHIVE_SORT,
	type ArchivedItem,
	type ArchiveCategoryFilter,
	type ArchiveFilters,
	type ArchiveSortColumn,
	type ArchiveSortRule,
	type RestoreOutcome
} from '$lib/features/archive/types';

/** Resizable columns of the archive table (checkbox + actions stay fixed). */
export type ArchiveTableColumn = 'name' | 'type' | 'linked' | 'archived' | 'retention';

/** Default column widths in px (double-clicking a resize handle restores these). */
export const ARCHIVE_COLUMN_WIDTHS: Record<ArchiveTableColumn, number> = {
	name: 340,
	type: 130,
	linked: 220,
	archived: 150,
	retention: 140
};

const MIN_COLUMN_WIDTH = 72;
const SEARCH_DEBOUNCE_MS = 300;

/**
 * Page-local UI state for /archive. URL search params are the single source of
 * truth for search/category/sort/pagination; the server load applies them and
 * returns the current page. This class owns overlays, column widths, and the
 * cross-page selection needed by batch restore.
 */
export class ArchivePageState {
	/** Debounced search draft (URL updates after the pause). */
	searchQuery = $state('');
	/** Sort rules mirrored from the URL for immediate header feedback. */
	sortRules = $state<ArchiveSortRule[]>([...DEFAULT_ARCHIVE_SORT]);

	/** Full archived set (dialogs and cross-page selection need all of it). */
	items = $state<ArchivedItem[]>([]);
	/** Rows on the current server-paginated page (drives select-all-visible). */
	pageItems = $state<ArchivedItem[]>([]);

	/** Selected row keys (`${kind}:${id}`) for batch restore. */
	readonly selected = new SvelteSet<string>();

	// Dialog state
	restoreTarget = $state<ArchivedItem | null>(null);
	purgeTarget = $state<ArchivedItem | null>(null);
	restoreOutcomes = $state<RestoreOutcome[] | null>(null);
	submitting = $state(false);

	private searchTimer: ReturnType<typeof setTimeout> | undefined;
	/** True while the debounced search still differs from the loaded URL. */
	private searchPending = false;

	constructor(items: ArchivedItem[], pageItems: ArchivedItem[], filters: ArchiveFilters) {
		this.syncFrom(items, pageItems, filters);
	}

	/** Re-syncs after every server load; drops selections that no longer exist. */
	syncFrom(items: ArchivedItem[], pageItems: ArchivedItem[], filters: ArchiveFilters): void {
		this.items = items;
		this.pageItems = pageItems;
		this.sortRules = filters.sorts;
		if (this.searchPending) {
			// Keep keystrokes typed while an older search result was in flight.
			if (filters.search === this.searchQuery.trim()) this.searchPending = false;
		} else {
			this.searchQuery = filters.search;
		}

		const keys = new SvelteSet(items.map((i) => i.key));
		for (const key of [...this.selected]) {
			if (!keys.has(key)) this.selected.delete(key);
		}
	}

	/**
	 * Pushes updated params onto the URL; the server load re-queries. Any
	 * change resets to page 1 unless `page` is explicitly updated.
	 */
	updateParams(updates: Record<string, string | null>): void {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		for (const [key, value] of Object.entries(updates)) {
			if (value === null || value === '') params.delete(key);
			else params.set(key, value);
		}
		if (!('page' in updates)) params.delete('page');
		// `type` is the legacy deep-link alias; `category` supersedes it.
		if ('category' in updates) params.delete('type');
		goto(`/archive?${params.toString()}`, { keepFocus: true, noScroll: true });
	}

	queueSearch(value: string): void {
		this.searchQuery = value;
		this.searchPending = true;
		clearTimeout(this.searchTimer);
		this.searchTimer = setTimeout(() => {
			this.updateParams({ q: this.searchQuery.trim() || null });
		}, SEARCH_DEBOUNCE_MS);
	}

	setCategory(category: ArchiveCategoryFilter): void {
		this.updateParams({ category: category === 'all' ? null : category });
	}

	clearFilters(): void {
		this.searchQuery = '';
		this.searchPending = false;
		clearTimeout(this.searchTimer);
		this.updateParams({ q: null, category: null });
	}

	setPage(target: number): void {
		this.updateParams({ page: target <= 1 ? null : String(target) });
	}

	toggleSort(column: ArchiveSortRule['column'], direction: 'asc' | 'desc'): void {
		const existing = this.sortRules.findIndex((r) => r.column === column);
		if (existing >= 0 && this.sortRules[existing].direction === direction) {
			// Re-picking the same column+direction removes that rule.
			this.applySorts(this.sortRules.filter((_, i) => i !== existing));
			return;
		}
		const rule: ArchiveSortRule = { column, direction };
		this.applySorts(
			existing >= 0
				? this.sortRules.map((r, i) => (i === existing ? rule : r))
				: [...this.sortRules, rule]
		);
	}

	clearSort(): void {
		this.applySorts([...DEFAULT_ARCHIVE_SORT]);
	}

	/** Header click cycles the rule; shift-click stacks it (multi-sort). */
	cycleSort(column: ArchiveSortColumn, additive: boolean): void {
		this.applySorts(cycleArchiveSort(this.sortRules, column, additive));
	}

	sortDirectionOf(column: ArchiveSortColumn): 'asc' | 'desc' | null {
		return this.sortRules.find((r) => r.column === column)?.direction ?? null;
	}

	/** Priority badge only makes sense once two or more rules are stacked. */
	sortPriorityOf(column: ArchiveSortColumn): number | null {
		if (this.sortRules.length < 2) return null;
		const index = this.sortRules.findIndex((r) => r.column === column);
		return index >= 0 ? index + 1 : null;
	}

	private applySorts(rules: ArchiveSortRule[]): void {
		const next = rules.length > 0 ? rules : [...DEFAULT_ARCHIVE_SORT];
		this.sortRules = next;
		this.updateParams({ sort: serializeArchiveSorts(next) });
	}

	// ─── Column resizing ─────────────────────────────────────────────────────

	/** Live column widths in px (session-only, never persisted). */
	columnWidths = $state<Record<ArchiveTableColumn, number>>({ ...ARCHIVE_COLUMN_WIDTHS });

	setColumnWidth(column: ArchiveTableColumn, width: number): void {
		this.columnWidths[column] = Math.max(MIN_COLUMN_WIDTH, Math.round(width));
	}

	/** Expiring alert "Review" shortcut: filter + most-urgent-first. */
	reviewExpiring(): void {
		this.updateParams({
			category: 'expiring',
			sort: serializeArchiveSorts([{ column: 'days_remaining', direction: 'asc' }])
		});
	}

	// ─── Selection ───────────────────────────────────────────────────────────

	toggleSelected(key: string): void {
		if (this.selected.has(key)) this.selected.delete(key);
		else this.selected.add(key);
	}

	toggleSelectAllVisible(): void {
		if (this.allVisibleSelected) {
			for (const item of this.pageItems) this.selected.delete(item.key);
		} else {
			for (const item of this.pageItems) this.selected.add(item.key);
		}
	}

	clearSelection(): void {
		this.selected.clear();
	}

	/** Selected items resolved against the full list (order: parents first). */
	selectedItems = $derived.by(() => {
		const kindOrder = { client: 0, application: 1, file: 2 } as const;
		return this.items
			.filter((i) => this.selected.has(i.key))
			.sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind]);
	});

	allVisibleSelected = $derived(
		this.pageItems.length > 0 && this.pageItems.every((i) => this.selected.has(i.key))
	);
}
