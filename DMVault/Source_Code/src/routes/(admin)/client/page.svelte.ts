import { goto } from '$app/navigation';
import { page } from '$app/state';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import type { ClientProfile } from '$lib/features/clients/types';

export class ClientsPageState {
	sheetOpen = $state(false);
	selectedClient: ClientProfile | null = $state(null);
	archiveOpen = $state(false);
	archiveTarget: ClientProfile | null = $state(null);
	searchDraft = $state('');
	refreshing = $state(false);

	private searchTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(initialSearch: string) {
		this.searchDraft = initialSearch;
	}

	openQuickView(client: ClientProfile): void {
		this.selectedClient = client;
		this.sheetOpen = true;
	}

	openArchive(client: ClientProfile): void {
		this.archiveTarget = client;
		this.archiveOpen = true;
	}

	closeArchive(): void {
		this.archiveOpen = false;
		this.archiveTarget = null;
	}

	updateParams(updates: Record<string, string | null>): void {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		for (const [key, value] of Object.entries(updates)) {
			if (value === null || value === '') params.delete(key);
			else params.set(key, value);
		}
		if (!('page' in updates)) params.delete('page');
		goto(`/client?${params.toString()}`, { keepFocus: true, noScroll: true });
	}

	queueSearch(value: string): void {
		this.searchDraft = value;
		clearTimeout(this.searchTimer);
		this.searchTimer = setTimeout(() => {
			this.updateParams({ search: this.searchDraft.trim() || null });
		}, 300);
	}

	clearFilters(): void {
		this.updateParams({ type: null, search: null, sort: null });
		this.searchDraft = '';
	}
}
