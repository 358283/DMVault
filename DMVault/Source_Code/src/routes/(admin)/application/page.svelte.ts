import { goto } from '$app/navigation';
import { page } from '$app/state';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import type { IpApplication } from '$lib/features/applications/types';

/**
 * Page-local UI state for the applications list. URL search params remain the
 * single source of truth for filters/sort/pagination - this class only owns
 * overlays (sheet, dialog) and the debounced search draft.
 */
export class ApplicationsPageState {
	sheetOpen = $state(false);
	selectedApp: IpApplication | null = $state(null);
	archiveOpen = $state(false);
	archiveTarget: IpApplication | null = $state(null);
	searchDraft = $state('');
	refreshing = $state(false);

	private searchTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(initialSearch: string) {
		this.searchDraft = initialSearch;
	}

	openQuickView(app: IpApplication): void {
		this.selectedApp = app;
		this.sheetOpen = true;
	}

	openArchive(app: IpApplication): void {
		this.archiveTarget = app;
		this.archiveOpen = true;
	}

	closeArchive(): void {
		this.archiveOpen = false;
		this.archiveTarget = null;
	}

	/**
	 * Pushes updated params onto the URL; the server load re-queries Supabase.
	 * Any change resets to page 1 unless `page` is explicitly updated.
	 */
	updateParams(updates: Record<string, string | null>): void {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		for (const [key, value] of Object.entries(updates)) {
			if (value === null || value === '') params.delete(key);
			else params.set(key, value);
		}
		if (!('page' in updates)) params.delete('page');
		goto(`/application?${params.toString()}`, { keepFocus: true, noScroll: true });
	}

	/** Debounced search-as-you-type. */
	queueSearch(value: string): void {
		this.searchDraft = value;
		clearTimeout(this.searchTimer);
		this.searchTimer = setTimeout(() => {
			this.updateParams({ search: this.searchDraft.trim() || null });
		}, 300);
	}

	clearFilters(): void {
		this.updateParams({ status: null, type: null, missingAppNum: null, search: null, sort: null });
		this.searchDraft = '';
	}
}
