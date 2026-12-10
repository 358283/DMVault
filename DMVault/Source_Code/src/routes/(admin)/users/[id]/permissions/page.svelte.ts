import { goto } from '$app/navigation';
import { SvelteSet } from 'svelte/reactivity';
import {
	computeGrantDiff,
	groupPermissionsByCategory,
	orderGrantDiff,
	type AccessRole,
	type GrantDiff,
	type PermissionCatalogItem,
	type PermissionGroup,
	type RolePermissionMap
} from '$lib/features/users/types';

/** Re-resolves catalog ids into display items (review dialog lists). */
function toItems(ids: readonly string[], catalog: readonly PermissionCatalogItem[]) {
	const byId = new Map(catalog.map((p) => [p.permission_id, p]));
	return ids.map((id) => byId.get(id)).filter((p) => p !== undefined);
}

/** Filters + regroups the catalog by search term and category chip. Pure. */
function filterGroups(
	catalog: readonly PermissionCatalogItem[],
	search: string,
	category: string
): PermissionGroup[] {
	const term = search.trim().toLowerCase();
	const filtered = catalog.filter((p) => {
		if (category !== 'all' && p.category !== category) return false;
		if (!term) return true;
		return (
			p.label.toLowerCase().includes(term) ||
			p.key.toLowerCase().includes(term) ||
			(p.description ?? '').toLowerCase().includes(term)
		);
	});
	return groupPermissionsByCategory(filtered);
}

/**
 * Page-local state for /users/[id]/permissions. Server data stays the source
 * of truth (re-synced via syncData after invalidate); this class owns the
 * editable override set, matrix filters, preset/compare drawers, dialogs, and
 * the unsaved-changes guard.
 */
export class UserAccessPageState {
	// ─── Server mirrors ─────────────────────────────────────────────────────
	private originalOverrideIds: string[] = $state([]);
	private originalPresetIds: string[] = $state([]);

	// ─── User override matrix ───────────────────────────────────────────────
	overrideIds = new SvelteSet<string>();
	search = $state('');
	category = $state('all');

	// ─── Role preset sheet ──────────────────────────────────────────────────
	activeRole: AccessRole | null = $state(null);
	presetIds = new SvelteSet<string>();
	presetSearch = $state('');
	presetCategory = $state('all');

	// ─── Compare drawer ─────────────────────────────────────────────────────
	compareOpen = $state(false);
	compareA = $state('');
	compareB = $state('');
	compareSearch = $state('');
	compareCategory = $state('all');
	differencesOnly = $state(false);

	// ─── Dialogs ────────────────────────────────────────────────────────────
	reviewOpen = $state(false);
	reviewContext: 'overrides' | 'preset' = $state('overrides');
	noteDraft = $state('');
	createRoleOpen = $state(false);
	deleteRoleOpen = $state(false);
	discardOpen = $state(false);

	// ─── Submitting flags ───────────────────────────────────────────────────
	saving = $state(false);
	creatingRole = $state(false);
	deletingRole = $state(false);

	private catalog: PermissionCatalogItem[] = [];
	private rolePermissionMap: RolePermissionMap = {};
	private pendingHref: string | null = null;
	private pendingAction: (() => void) | null = null;

	/** Re-seeds editable state from fresh server data (load + invalidations). */
	syncData(
		overrideIds: readonly string[],
		rolePermissionMap: RolePermissionMap,
		catalog: readonly PermissionCatalogItem[]
	): void {
		this.catalog = [...catalog];
		this.rolePermissionMap = rolePermissionMap;
		this.originalOverrideIds = [...overrideIds];
		this.overrideIds.clear();
		for (const id of overrideIds) this.overrideIds.add(id);
		// Keep an open preset sheet aligned with fresh preset data.
		if (this.activeRole) this.seedPreset(this.activeRole);
	}

	// ─── Grouped + filtered views ───────────────────────────────────────────

	get groups(): PermissionGroup[] {
		return filterGroups(this.catalog, this.search, this.category);
	}

	get presetGroups(): PermissionGroup[] {
		return filterGroups(this.catalog, this.presetSearch, this.presetCategory);
	}

	get compareGroups(): PermissionGroup[] {
		return filterGroups(this.catalog, this.compareSearch, this.compareCategory);
	}

	get allGroups(): PermissionGroup[] {
		return groupPermissionsByCategory(this.catalog);
	}

	// ─── User override editing ──────────────────────────────────────────────

	get overridesDirty(): boolean {
		if (this.overrideIds.size !== this.originalOverrideIds.length) return true;
		for (const id of this.overrideIds) {
			if (!this.originalOverrideIds.includes(id)) return true;
		}
		return false;
	}

	toggleOverride(id: string, inherited: ReadonlySet<string>): void {
		if (inherited.has(id)) return; // role grants can't be revoked per-user
		if (this.overrideIds.has(id)) this.overrideIds.delete(id);
		else this.overrideIds.add(id);
	}

	/**
	 * Bulk category action: when every row is already effective-on, clear all
	 * overrides in the category (role grants stay on via inheritance, there is
	 * no deny mechanism); otherwise grant everything in the category.
	 */
	toggleOverrideCategory(
		perms: readonly PermissionCatalogItem[],
		inherited: ReadonlySet<string>
	): void {
		const allOn = perms.every(
			(p) => inherited.has(p.permission_id) || this.overrideIds.has(p.permission_id)
		);
		for (const p of perms) {
			if (allOn) this.overrideIds.delete(p.permission_id);
			else if (!inherited.has(p.permission_id)) this.overrideIds.add(p.permission_id);
		}
	}

	/** Marks the current override set as saved (disarms the leave guard). */
	markOverridesSaved(): void {
		this.originalOverrideIds = [...this.overrideIds];
	}

	// ─── Role preset editing ────────────────────────────────────────────────

	openPreset(role: AccessRole): void {
		this.activeRole = role;
		this.presetSearch = '';
		this.presetCategory = 'all';
		this.seedPreset(role);
	}

	private seedPreset(role: AccessRole): void {
		// System Admin preset is read-only and conceptually holds everything.
		const ids =
			role.name === 'System Admin'
				? this.catalog.map((p) => p.permission_id)
				: (this.rolePermissionMap[role.name] ?? []);
		this.originalPresetIds = [...ids];
		this.presetIds.clear();
		for (const id of ids) this.presetIds.add(id);
	}

	get presetDirty(): boolean {
		if (!this.activeRole || this.activeRole.name === 'System Admin') return false;
		if (this.presetIds.size !== this.originalPresetIds.length) return true;
		for (const id of this.presetIds) {
			if (!this.originalPresetIds.includes(id)) return true;
		}
		return false;
	}

	togglePreset(id: string): void {
		if (this.presetIds.has(id)) this.presetIds.delete(id);
		else this.presetIds.add(id);
	}

	togglePresetCategory(perms: readonly PermissionCatalogItem[]): void {
		const allOn = perms.every((p) => this.presetIds.has(p.permission_id));
		for (const p of perms) {
			if (allOn) this.presetIds.delete(p.permission_id);
			else this.presetIds.add(p.permission_id);
		}
	}

	markPresetSaved(): void {
		this.originalPresetIds = [...this.presetIds];
	}

	closePreset(): void {
		this.activeRole = null;
	}

	/** Closes the preset sheet, prompting when the preset has unsaved edits. */
	requestClosePreset(): void {
		if (!this.presetDirty) {
			this.closePreset();
			return;
		}
		this.pendingAction = () => this.closePreset();
		this.discardOpen = true;
	}

	// ─── Compare drawer ─────────────────────────────────────────────────────

	openCompare(roles: readonly AccessRole[]): void {
		if (!this.compareA) {
			this.compareA = this.activeRole?.name ?? roles[0]?.name ?? '';
			this.compareB = roles.find((r) => r.name !== this.compareA)?.name ?? '';
		}
		this.compareOpen = true;
	}

	/** Effective grant for compare cells: System Admin conceptually holds all. */
	compareHas(roleName: string, permissionId: string): boolean {
		if (roleName === 'System Admin') return true;
		return (this.rolePermissionMap[roleName] ?? []).includes(permissionId);
	}

	// ─── Review-before-commit ───────────────────────────────────────────────

	get reviewDiff(): GrantDiff {
		const raw =
			this.reviewContext === 'overrides'
				? computeGrantDiff(this.originalOverrideIds, [...this.overrideIds])
				: computeGrantDiff(this.originalPresetIds, [...this.presetIds]);
		return orderGrantDiff(raw, this.catalog);
	}

	get reviewAdded() {
		return toItems(this.reviewDiff.added, this.catalog);
	}

	get reviewRemoved() {
		return toItems(this.reviewDiff.removed, this.catalog);
	}

	requestSaveOverrides(): void {
		if (!this.overridesDirty) return;
		this.reviewContext = 'overrides';
		this.noteDraft = '';
		this.reviewOpen = true;
	}

	requestSavePreset(): void {
		if (!this.presetDirty) return;
		this.reviewContext = 'preset';
		this.noteDraft = '';
		this.reviewOpen = true;
	}

	// ─── Unsaved-changes guard ──────────────────────────────────────────────

	get anyDirty(): boolean {
		return this.overridesDirty || (this.activeRole !== null && this.presetDirty);
	}

	requestLeave(href: string): void {
		if (!this.anyDirty) {
			void goto(href);
			return;
		}
		this.pendingHref = href;
		this.discardOpen = true;
	}

	confirmDiscard(): void {
		this.discardOpen = false;
		if (this.pendingAction) {
			const action = this.pendingAction;
			this.pendingAction = null;
			action();
			return;
		}
		const href = this.pendingHref ?? '/users';
		this.pendingHref = null;
		this.markOverridesSaved();
		this.markPresetSaved();
		void goto(href);
	}

	cancelDiscard(): void {
		this.discardOpen = false;
		this.pendingHref = null;
		this.pendingAction = null;
	}
}
