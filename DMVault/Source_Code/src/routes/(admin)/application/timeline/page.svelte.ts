import { goto } from '$app/navigation';
import { page } from '$app/state';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import type { TimelineView } from '$lib/features/timeline/types';

/**
 * Page-local UI state for the timeline. URL search params remain the single
 * source of truth for filters/sort/pagination/view/month - this class only
 * owns the debounced search draft and refresh spinner.
 */
export class TimelinePageState {
	searchDraft = $state('');
	refreshing = $state(false);

	private searchTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(initialSearch: string) {
		this.searchDraft = initialSearch;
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
		goto(`/application/timeline?${params.toString()}`, { keepFocus: true, noScroll: true });
	}

	/** Debounced search-as-you-type. */
	queueSearch(value: string): void {
		this.searchDraft = value;
		clearTimeout(this.searchTimer);
		this.searchTimer = setTimeout(() => {
			this.updateParams({ search: this.searchDraft.trim() || null });
		}, 300);
	}

	/** List ⇄ calendar toggle (calendar is the only non-default view). */
	setView(view: TimelineView): void {
		this.updateParams({ view: view === 'calendar' ? 'calendar' : null });
	}

	/** Month navigation for the calendar grid; null = current month. */
	gotoMonth(monthParam: string | null): void {
		this.updateParams({ month: monthParam });
	}

	clearFilters(): void {
		this.updateParams({ status: null, team: null, search: null, sort: null });
		this.searchDraft = '';
	}
}
