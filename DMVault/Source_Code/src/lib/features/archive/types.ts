import { z } from 'zod';

/**
 * Archive module types - zod schemas mirroring the api.list_archived_items()
 * payload plus the unified row model the /archive page renders.
 */

// ─── RPC payload schemas ─────────────────────────────────────────────────────

export const ArchivedClientSchema = z.object({
	client_id: z.string().uuid(),
	display_name: z.string(),
	is_individual: z.boolean(),
	email: z.string().nullable(),
	archived_at: z.string(),
	archived_application_ids: z.array(z.string().uuid()),
	archived_application_count: z.number().int(),
	active_application_count: z.number().int(),
	archived_file_count: z.number().int()
});

export const ArchivedApplicationSchema = z.object({
	application_id: z.string().uuid(),
	application_number: z.string().nullable(),
	title_of_invention: z.string().nullable(),
	status: z.string().nullable(),
	archived_at: z.string(),
	client_id: z.string().uuid().nullable(),
	client_name: z.string().nullable(),
	client_is_archived: z.boolean(),
	archived_file_ids: z.array(z.string().uuid()),
	archived_file_count: z.number().int(),
	active_file_count: z.number().int()
});

export const ArchivedFileSchema = z.object({
	file_id: z.string().uuid(),
	file_name: z.string(),
	category: z.string().nullable(),
	size: z.number().int().nullable(),
	archived_at: z.string(),
	application_id: z.string().uuid().nullable(),
	application_title: z.string().nullable(),
	application_is_archived: z.boolean(),
	client_id: z.string().uuid().nullable(),
	client_name: z.string().nullable()
});

export const ArchivedItemsPayloadSchema = z.object({
	clients: z.array(ArchivedClientSchema),
	applications: z.array(ArchivedApplicationSchema),
	files: z.array(ArchivedFileSchema)
});

export type ArchivedClient = z.infer<typeof ArchivedClientSchema>;
export type ArchivedApplication = z.infer<typeof ArchivedApplicationSchema>;
export type ArchivedFile = z.infer<typeof ArchivedFileSchema>;
export type ArchivedItemsPayload = z.infer<typeof ArchivedItemsPayloadSchema>;

// ─── Unified row model ───────────────────────────────────────────────────────

export type ArchiveKind = 'client' | 'application' | 'file';

export const ARCHIVE_KIND_LABELS: Record<ArchiveKind, string> = {
	client: 'Client',
	application: 'Application',
	file: 'File'
};

/** One row in the unified archive table, flattened from all three categories. */
export interface ArchivedItem {
	kind: ArchiveKind;
	/** Composite key `${kind}:${id}` - unique across the whole table. */
	key: string;
	id: string;
	/** Primary label: client display name, application title, or file name. */
	name: string;
	/** Secondary context: e.g. "Patent Application · Acme Corp" for a file. */
	context: string;
	archivedAt: string;
	/** Days until the 30-day retention window ends (0 = purge due). */
	daysRemaining: number;
	/** Parent linkage used by the dependency-aware restore dialog. */
	parent: { kind: ArchiveKind; id: string; name: string; isArchived: boolean } | null;
	/** Archived children restorable alongside this item (cascade offer). */
	linkedChildren: { kind: ArchiveKind; id: string; name: string }[];
}

// ─── Restore RPC result schema ───────────────────────────────────────────────

export const RestoreOutcomeSchema = z.object({
	kind: z.enum(['client', 'application', 'file']),
	id: z.string().uuid(),
	restored: z.boolean(),
	reason: z.enum(['not_found', 'no_permission', 'parent_archived']).nullable(),
	/**
	 * Display name carried by cascade-restored file rows (un-archived by the
	 * app→files trigger while restoring their parent application). Absent on
	 * payload rows, which resolve names client-side from the archive items.
	 */
	name: z.string().optional()
});

export const RestoreOutcomeListSchema = z.array(RestoreOutcomeSchema);

export type RestoreOutcome = z.infer<typeof RestoreOutcomeSchema>;

export const RESTORE_SKIP_REASON_LABELS: Record<NonNullable<RestoreOutcome['reason']>, string> = {
	not_found: 'No longer archived',
	no_permission: 'Missing permission',
	parent_archived: 'Parent still archived'
};

// ─── Filters / sort ──────────────────────────────────────────────────────────

export type ArchiveCategoryFilter = 'all' | 'expiring' | ArchiveKind;

export const ARCHIVE_CATEGORY_LABELS: Record<ArchiveCategoryFilter, string> = {
	all: 'All Items',
	expiring: 'Expiring < 7 Days',
	client: 'Clients',
	application: 'Applications',
	file: 'Files'
};

export type ArchiveSortColumn = 'days_remaining' | 'archived_at' | 'name' | 'type';

export const ARCHIVE_SORTABLE_COLUMN_LABELS: Record<ArchiveSortColumn, string> = {
	days_remaining: 'Days Remaining',
	archived_at: 'Archive Date',
	name: 'Name',
	type: 'Type'
};

export interface ArchiveSortRule {
	column: ArchiveSortColumn;
	direction: 'asc' | 'desc';
}

/** Rows per page in the archive table. */
export const ARCHIVE_PAGE_SIZE = 15;

/** Default ordering: most urgent to purge first. */
export const DEFAULT_ARCHIVE_SORT: readonly ArchiveSortRule[] = [
	{ column: 'days_remaining', direction: 'asc' }
];

/** Shared state of the archive table controls (mirrored in the URL). */
export interface ArchiveFilters {
	search: string;
	category: ArchiveCategoryFilter;
	sorts: ArchiveSortRule[];
}

/** Retention window in days before an archived item is purge-eligible. */
export const RETENTION_DAYS = 30;

/** Items at or below this many remaining days are surfaced in the alert card. */
export const EXPIRING_SOON_DAYS = 7;

/** Days-remaining tiers drive badge colors. */
export function getDaysRemainingUrgency(days: number): 'critical' | 'warning' | 'normal' {
	if (days <= EXPIRING_SOON_DAYS) return 'critical';
	if (days <= 14) return 'warning';
	return 'normal';
}
