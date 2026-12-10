import { goto } from '$app/navigation';
import { page } from '$app/state';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import type { ClientProfileWithApps, ViewMode } from '$lib/features/files/types';

/** UI-only state for the files directory. URL params own query state. */
export class FilesPageState {
	viewMode = $state<ViewMode>('grid');
	archivingClient = $state<ClientProfileWithApps | null>(null);
	searchDraft = $state('');
	refreshing = $state(false);
	scanHistoryOpen = $state(false);

	private searchTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(initialSearch: string) {
		this.searchDraft = initialSearch;
		if (typeof window !== 'undefined') {
			const savedMode = localStorage.getItem('dmvault_files_view_mode');
			if (savedMode === 'grid' || savedMode === 'list') this.viewMode = savedMode;
		}
	}

	updateParams(updates: Record<string, string | null>): void {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		for (const [key, value] of Object.entries(updates)) {
			if (value === null || value === '') params.delete(key);
			else params.set(key, value);
		}
		if (!('page' in updates)) params.delete('page');
		goto(`/files?${params.toString()}`, { keepFocus: true, noScroll: true });
	}

	queueSearch(value: string): void {
		this.searchDraft = value;
		clearTimeout(this.searchTimer);
		this.searchTimer = setTimeout(() => {
			this.updateParams({ search: this.searchDraft.trim() || null });
		}, 300);
	}

	clearFilters(): void {
		this.searchDraft = '';
		this.updateParams({ search: null, type: null, sort: null });
	}

	setViewMode(mode: ViewMode): void {
		this.viewMode = mode;
		if (typeof window !== 'undefined') localStorage.setItem('dmvault_files_view_mode', mode);
	}

	openArchiveDialog(client: ClientProfileWithApps): void {
		this.archivingClient = client;
	}

	closeArchiveDialog(): void {
		this.archivingClient = null;
	}

	openScanHistory(): void {
		this.scanHistoryOpen = true;
	}

	closeScanHistory(): void {
		this.scanHistoryOpen = false;
	}
}
