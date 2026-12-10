import { goto } from '$app/navigation';
import { page } from '$app/state';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import type { AdminUser } from '$lib/features/users/types';

/**
 * Page-local UI state for the users list. URL search params remain the
 * single source of truth for filters/sort/pagination, this class only owns
 * overlays (sheet, row-action dialogs) and the debounced search draft.
 */
export class UsersPageState {
	sheetOpen = $state(false);
	selectedUser: AdminUser | null = $state(null);
	archiveOpen = $state(false);
	archiveTarget: AdminUser | null = $state(null);
	resetOpen = $state(false);
	resetTarget: AdminUser | null = $state(null);
	inviteOpen = $state(false);
	inviteTarget: AdminUser | null = $state(null);
	roleOpen = $state(false);
	roleTarget: AdminUser | null = $state(null);
	deleteTarget: AdminUser | null = $state(null);
	searchDraft = $state('');
	refreshing = $state(false);
	/** True while the archive/restore action is in flight (dialog spinner). */
	archiving = $state(false);
	/** True while the permanent delete action is in flight (dialog spinner). */
	deleting = $state(false);

	private searchTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(initialSearch: string) {
		this.searchDraft = initialSearch;
	}

	openQuickView(user: AdminUser): void {
		this.selectedUser = user;
		this.sheetOpen = true;
	}

	openArchive(user: AdminUser): void {
		this.archiveTarget = user;
		this.archiveOpen = true;
	}

	closeArchive(): void {
		this.archiveOpen = false;
		this.archiveTarget = null;
	}

	openReset(user: AdminUser): void {
		this.resetTarget = user;
		this.resetOpen = true;
	}

	closeReset(): void {
		this.resetOpen = false;
		this.resetTarget = null;
	}

	openInvite(user: AdminUser): void {
		this.inviteTarget = user;
		this.inviteOpen = true;
	}

	closeInvite(): void {
		this.inviteOpen = false;
		this.inviteTarget = null;
	}

	openRole(user: AdminUser): void {
		this.roleTarget = user;
		this.roleOpen = true;
	}

	closeRole(): void {
		this.roleOpen = false;
		this.roleTarget = null;
	}

	openDelete(user: AdminUser): void {
		this.deleteTarget = user;
	}

	closeDelete(): void {
		this.deleteTarget = null;
	}

	/** Row double-click alternative: jump straight to the full profile page. */
	openProfile(user: AdminUser): void {
		goto(`/users/${user.user_id}`);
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
		goto(`/users?${params.toString()}`, { keepFocus: true, noScroll: true });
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
		this.updateParams({ role: null, status: null, search: null, sort: null });
		this.searchDraft = '';
	}
}
