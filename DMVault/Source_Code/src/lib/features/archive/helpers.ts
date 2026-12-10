import { fuzzyFilter } from '$lib/utils/fuzzy';
import type {
	ArchivedItem,
	ArchivedItemsPayload,
	ArchiveCategoryFilter,
	ArchiveKind,
	ArchiveSortColumn,
	ArchiveSortRule
} from './types';
import {
	ARCHIVE_KIND_LABELS,
	ARCHIVE_SORTABLE_COLUMN_LABELS,
	DEFAULT_ARCHIVE_SORT,
	EXPIRING_SOON_DAYS,
	RETENTION_DAYS
} from './types';

/**
 * Pure helpers for the /archive page: payload flattening, retention math,
 * multi-column sorting, and restore/purge scope computation.
 */

/** Days left in the 30-day retention window (clamped at 0). */
export function daysRemaining(archivedAt: string, now: Date = new Date()): number {
	const archived = new Date(archivedAt).getTime();
	if (Number.isNaN(archived)) return RETENTION_DAYS;
	const purgeAt = archived + RETENTION_DAYS * 24 * 60 * 60 * 1000;
	return Math.max(0, Math.ceil((purgeAt - now.getTime()) / (24 * 60 * 60 * 1000)));
}

function itemKey(kind: ArchiveKind, id: string): string {
	return `${kind}:${id}`;
}

/**
 * Flattens the three-category RPC payload into one unified row list with
 * relational context (parent names, linked archived children) resolved.
 */
export function flattenArchivedItems(
	payload: ArchivedItemsPayload,
	now: Date = new Date()
): ArchivedItem[] {
	const items: ArchivedItem[] = [];

	// Application id → title lookup so file rows can name their parent.
	const appTitles = new Map(payload.applications.map((a) => [a.application_id, a]));
	// File id → name lookup so application rows can name linked children.
	const fileNames = new Map(payload.files.map((f) => [f.file_id, f.file_name]));

	for (const client of payload.clients) {
		const children = client.archived_application_ids
			.map((id) => appTitles.get(id))
			.filter((a) => a !== undefined)
			.map((a) => ({
				kind: 'application' as const,
				id: a.application_id,
				name: a.title_of_invention ?? a.application_number ?? 'Untitled Application'
			}));
		items.push({
			kind: 'client',
			key: itemKey('client', client.client_id),
			id: client.client_id,
			name: client.display_name,
			context: client.email ?? '',
			archivedAt: client.archived_at,
			daysRemaining: daysRemaining(client.archived_at, now),
			parent: null,
			linkedChildren: children
		});
	}

	for (const app of payload.applications) {
		const children = app.archived_file_ids.map((id) => ({
			kind: 'file' as const,
			id,
			name: fileNames.get(id) ?? 'Unknown File'
		}));
		items.push({
			kind: 'application',
			key: itemKey('application', app.application_id),
			id: app.application_id,
			name: app.title_of_invention ?? 'Untitled Application',
			context: app.application_number ?? '',
			archivedAt: app.archived_at,
			daysRemaining: daysRemaining(app.archived_at, now),
			parent:
				app.client_id && app.client_name
					? {
							kind: 'client' as const,
							id: app.client_id,
							name: app.client_name,
							isArchived: app.client_is_archived
						}
					: null,
			linkedChildren: children
		});
	}

	for (const file of payload.files) {
		const parentName = file.application_title ?? null;
		items.push({
			kind: 'file',
			key: itemKey('file', file.file_id),
			id: file.file_id,
			name: file.file_name,
			context: file.category ?? '',
			archivedAt: file.archived_at,
			daysRemaining: daysRemaining(file.archived_at, now),
			parent:
				file.application_id && parentName
					? {
							kind: 'application' as const,
							id: file.application_id,
							name: parentName,
							isArchived: file.application_is_archived
						}
					: null,
			linkedChildren: []
		});
	}

	return items;
}

// ─── Filtering ───────────────────────────────────────────────────────────────

/** Maps `?type=` deep-link values from entity pages to category filters. */
export const ARCHIVE_TYPE_PARAM_MAP: Record<string, ArchiveCategoryFilter> = {
	clients: 'client',
	applications: 'application',
	files: 'file',
	expiring: 'expiring'
};

/** Category + fuzzy search filter shared by the server load. */
export function filterArchivedItems(
	items: readonly ArchivedItem[],
	filters: { search: string; category: ArchiveCategoryFilter }
): ArchivedItem[] {
	let list = [...items];
	if (filters.category === 'expiring') {
		list = list.filter((i) => i.daysRemaining <= EXPIRING_SOON_DAYS);
	} else if (filters.category !== 'all') {
		list = list.filter((i) => i.kind === filters.category);
	}
	return fuzzyFilter(list, filters.search, (i) => [
		i.name,
		i.context,
		i.parent?.name,
		...i.linkedChildren.map((c) => c.name)
	]);
}

/** Unfiltered chip counts for the toolbar. */
export function countArchiveCategories(
	items: readonly ArchivedItem[]
): Record<ArchiveCategoryFilter, number> {
	const counts: Record<ArchiveCategoryFilter, number> = {
		all: items.length,
		expiring: 0,
		client: 0,
		application: 0,
		file: 0
	};
	for (const item of items) {
		counts[item.kind]++;
		if (item.daysRemaining <= EXPIRING_SOON_DAYS) counts.expiring++;
	}
	return counts;
}

// ─── Sorting ─────────────────────────────────────────────────────────────────

/** Parses the `?sort=column:dir,...` param; invalid/duplicate rules are dropped. */
export function parseArchiveSorts(raw: string | null): ArchiveSortRule[] {
	if (!raw) return [...DEFAULT_ARCHIVE_SORT];

	const rules: ArchiveSortRule[] = [];
	for (const part of raw.split(',')) {
		const [column, direction] = part.split(':');
		if (
			!(column in ARCHIVE_SORTABLE_COLUMN_LABELS) ||
			(direction !== 'asc' && direction !== 'desc') ||
			rules.some((rule) => rule.column === column)
		) {
			continue;
		}
		rules.push({ column: column as ArchiveSortColumn, direction });
	}
	return rules.length > 0 ? rules : [...DEFAULT_ARCHIVE_SORT];
}

/** Serializes sort rules for the URL; null means the default ordering. */
export function serializeArchiveSorts(rules: readonly ArchiveSortRule[]): string | null {
	if (rules.length === 0) return null;
	return rules.map((rule) => `${rule.column}:${rule.direction}`).join(',');
}

const KIND_ORDER: Record<ArchiveKind, number> = { client: 0, application: 1, file: 2 };

function compareItems(a: ArchivedItem, b: ArchivedItem, rule: ArchiveSortRule): number {
	let result = 0;
	switch (rule.column) {
		case 'days_remaining':
			result = a.daysRemaining - b.daysRemaining;
			break;
		case 'archived_at':
			result = new Date(a.archivedAt).getTime() - new Date(b.archivedAt).getTime();
			break;
		case 'name':
			result = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
			break;
		case 'type':
			result = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
			break;
	}
	return rule.direction === 'desc' ? -result : result;
}

/** Priority multi-column sort; ties broken by name for stable output. */
export function sortArchivedItems(
	items: readonly ArchivedItem[],
	rules: readonly ArchiveSortRule[]
): ArchivedItem[] {
	const sorted = [...items];
	sorted.sort((a, b) => {
		for (const rule of rules) {
			const result = compareItems(a, b, rule);
			if (result !== 0) return result;
		}
		return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
	});
	return sorted;
}

/**
 * Header-click sort cycling. Plain click makes the column the sole rule
 * (none → asc → desc → removed); shift-click toggles it inside the existing
 * stack (append → flip direction → remove). Pure.
 */
export function cycleArchiveSort(
	rules: readonly ArchiveSortRule[],
	column: ArchiveSortColumn,
	additive: boolean
): ArchiveSortRule[] {
	const existing = rules.find((r) => r.column === column);
	if (additive) {
		if (!existing) return [...rules, { column, direction: 'asc' }];
		if (existing.direction === 'asc') {
			return rules.map((r) => (r.column === column ? { ...r, direction: 'desc' } : r));
		}
		return rules.filter((r) => r.column !== column);
	}
	if (!existing) return [{ column, direction: 'asc' }];
	if (existing.direction === 'asc') return [{ column, direction: 'desc' }];
	return rules.filter((r) => r.column !== column);
}

// ─── Restore scope ───────────────────────────────────────────────────────────

export interface RestoreSelection {
	kind: ArchiveKind;
	id: string;
}

/**
 * Builds the restore payload for one item, optionally including its archived
 * parent (required when the parent is still archived) and linked archived
 * children (the 1-click cascade offer). Parents are emitted before children -
 * the RPC also restores topologically, so this is belt-and-braces ordering.
 */
export function buildRestorePayload(
	item: ArchivedItem,
	options: { includeParent: boolean; includeChildren: boolean }
): RestoreSelection[] {
	const payload: RestoreSelection[] = [];
	if (options.includeParent && item.parent?.isArchived) {
		payload.push({ kind: item.parent.kind, id: item.parent.id });
	}
	payload.push({ kind: item.kind, id: item.id });
	if (options.includeChildren) {
		for (const child of item.linkedChildren) {
			payload.push({ kind: child.kind, id: child.id });
		}
	}
	return payload;
}

/**
 * Builds a batch restore payload from the selected rows, automatically
 * including any archived parents (recursively) that a restore depends on -
 * e.g. selecting an application whose client is archived pulls the client in.
 * Returns the payload plus the auto-included parents so the dialog can
 * disclose them ("This will also restore Client X").
 */
export function buildBatchRestorePayload(
	selected: readonly ArchivedItem[],
	all: readonly ArchivedItem[]
): { payload: RestoreSelection[]; autoIncludedParents: { kind: ArchiveKind; name: string }[] } {
	const byKey = new Map(all.map((i) => [i.key, i]));
	const included = new Set<string>();
	const payload: RestoreSelection[] = [];
	const autoIncludedParents: { kind: ArchiveKind; name: string }[] = [];

	function addWithParents(item: ArchivedItem): void {
		if (item.parent?.isArchived) {
			const parentItem = byKey.get(`${item.parent.kind}:${item.parent.id}`);
			if (parentItem && !included.has(parentItem.key)) {
				addWithParents(parentItem);
				autoIncludedParents.push({ kind: parentItem.kind, name: parentItem.name });
			}
		}
		if (!included.has(item.key)) {
			included.add(item.key);
			payload.push({ kind: item.kind, id: item.id });
		}
	}

	for (const item of selected) addWithParents(item);
	return { payload, autoIncludedParents };
}

// ─── Purge scope ─────────────────────────────────────────────────────────────

export interface PurgeScope {
	applications: { id: string; name: string }[];
	files: { id: string; name: string }[];
}

/**
 * Computes what else gets wiped when permanently deleting `item`:
 * purging a client also purges its archived applications and their archived
 * files; purging an application also purges its archived files.
 */
export function computePurgeScope(item: ArchivedItem, all: readonly ArchivedItem[]): PurgeScope {
	const scope: PurgeScope = { applications: [], files: [] };

	if (item.kind === 'file') return scope;

	if (item.kind === 'application') {
		scope.files = all
			.filter((i) => i.kind === 'file' && i.parent?.id === item.id)
			.map((i) => ({ id: i.id, name: i.name }));
		return scope;
	}

	// client: all archived applications it owns + all their archived files
	const apps = all.filter((i) => i.kind === 'application' && i.parent?.id === item.id);
	scope.applications = apps.map((i) => ({ id: i.id, name: i.name }));
	const appIds = new Set(apps.map((i) => i.id));
	scope.files = all
		.filter((i) => i.kind === 'file' && i.parent !== null && appIds.has(i.parent.id))
		.map((i) => ({ id: i.id, name: i.name }));
	return scope;
}

/** Human-readable cascade summary for the purge dialog. */
export function describePurgeScope(item: ArchivedItem, scope: PurgeScope): string {
	const parts: string[] = [`this ${ARCHIVE_KIND_LABELS[item.kind].toLowerCase()}`];
	if (scope.applications.length > 0) {
		parts.push(
			`${scope.applications.length} linked application${scope.applications.length === 1 ? '' : 's'}`
		);
	}
	if (scope.files.length > 0) {
		parts.push(`${scope.files.length} linked file${scope.files.length === 1 ? '' : 's'}`);
	}
	return parts.join(' + ');
}
