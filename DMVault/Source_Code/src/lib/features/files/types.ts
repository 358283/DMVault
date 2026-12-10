import { z } from 'zod';
import { APPLICATION_STATUS } from '$lib/features/applications/types';
import { containsMarkup } from '$lib/utils/input-injection';

/** Mirrors `private.file_category` (document classification per file). */
export const FILE_CATEGORIES = [
	'Specification',
	'Claims',
	'Abstract',
	'Drawings',
	'Declaration',
	'Assignment',
	'Power of Attorney',
	'Priority Document',
	'Formality',
	'Official Action',
	'Client Correspondence',
	'Other'
] as const;

export type FileCategory = (typeof FILE_CATEGORIES)[number];

/**
 * Mirrors `private.file_metadata` via `api.file_metadata` (unarchived rows).
 * Everything here is ciphertext-adjacent metadata - no plaintext, no keys.
 */
export const FileMetadataSchema = z.object({
	file_id: z.uuid(),
	application_id: z.uuid(),
	uploader_id: z.uuid().nullable(),
	uploader_name: z.string().nullable(),
	file_name: z.string(),
	mime_type: z.string(),
	size: z.number(),
	storage_path: z.string(),
	original_hash: z.string(),
	/** SHA-256 of the stored ciphertext; null until backfilled (legacy rows). */
	encrypted_hash: z.string().nullable(),
	file_nonce: z.string(),
	current_version: z.number().int(),
	category: z.enum(FILE_CATEGORIES).default('Other'),
	is_archived: z.boolean(),
	archived_at: z.string().nullable(),
	created_at: z.string(),
	updated_at: z.string()
});

export type FileMetadata = z.infer<typeof FileMetadataSchema>;

/** A file row enriched with the uploader's display name for the table. */
export interface ApplicationFile extends FileMetadata {
	uploader_name: string;
	/** True while a security finding is quarantined or restoring. */
	is_quarantined?: boolean;
}

/** Mirrors `private.file_dek` - a wrapped DEK grant (never the raw DEK). */
export const FileDekSchema = z.object({
	dek_id: z.uuid(),
	file_id: z.uuid(),
	user_id: z.uuid(),
	encrypted_dek: z.string(),
	dek_nonce: z.string(),
	ephemeral_public_key: z.string(),
	created_at: z.string()
});

export type FileDek = z.infer<typeof FileDekSchema>;

/** Mirrors `private.file_ledger` - one block per version, hash-chained. */
export const FileLedgerSchema = z.object({
	block_id: z.uuid(),
	file_id: z.uuid(),
	sequence: z.number().int(),
	previous_block: z.string(),
	hash: z.string(),
	uploader_id: z.uuid().nullable(),
	uploader_name: z.string().nullable(),
	timestamp_ms: z.number(),
	file_hash: z.string(),
	created_at: z.string()
});

export type FileLedger = z.infer<typeof FileLedgerSchema>;

/** Per-file outcome recorded by the storage integrity scanner. */
export const SCAN_RESULT_STATUSES = [
	'verified',
	'mismatch',
	'missing',
	'error',
	'no_baseline'
] as const;

export type ScanResultStatus = (typeof SCAN_RESULT_STATUSES)[number];

/** Display labels for scan result statuses (badges in the scan history dialog). */
export const SCAN_RESULT_STATUS_LABELS: Record<ScanResultStatus, string> = {
	verified: 'Verified',
	mismatch: 'Hash Mismatch',
	missing: 'Blob Missing',
	error: 'Scan Error',
	no_baseline: 'No Baseline'
} as const;

/** Mirrors `private.file_integrity_scans` via `api.file_integrity_scans`, one run of the daily scanner. */
export const FileIntegrityScanSchema = z.object({
	scan_id: z.uuid(),
	status: z.enum(['running', 'completed', 'failed']),
	triggered_by: z.enum(['schedule', 'manual']),
	started_at: z.string(),
	completed_at: z.string().nullable(),
	duration_seconds: z.number().int().nullable(),
	files_total: z.number().int(),
	files_verified: z.number().int(),
	files_mismatched: z.number().int(),
	files_missing: z.number().int(),
	files_errored: z.number().int(),
	files_no_baseline: z.number().int(),
	error_message: z.string().nullable(),
	created_at: z.string()
});

export type FileIntegrityScan = z.infer<typeof FileIntegrityScanSchema>;

/** Mirrors `private.file_integrity_scan_results` via `api.file_integrity_scan_results`. */
export const FileIntegrityScanResultSchema = z.object({
	result_id: z.uuid(),
	scan_id: z.uuid(),
	file_id: z.uuid().nullable(),
	file_name: z.string(),
	storage_path: z.string(),
	version: z.number().int(),
	expected_hash: z.string().nullable(),
	actual_hash: z.string().nullable(),
	status: z.enum(SCAN_RESULT_STATUSES),
	size_bytes: z.number().nullable(),
	error_message: z.string().nullable(),
	created_at: z.string()
});

export type FileIntegrityScanResult = z.infer<typeof FileIntegrityScanResultSchema>;

/** Issue counts that should flag a scan run as attention-worthy in the UI. */
export function scanIssueCount(
	scan: Pick<FileIntegrityScan, 'files_mismatched' | 'files_missing' | 'files_errored'>
): number {
	return scan.files_mismatched + scan.files_missing + scan.files_errored;
}

/** True when a completed scan found swapped/missing/unscannable blobs. */
export function scanHasIssues(
	scan: Pick<FileIntegrityScan, 'files_mismatched' | 'files_missing' | 'files_errored'>
): boolean {
	return scanIssueCount(scan) > 0;
}

/** Row of `api.list_key_directory()` - a valid share/encrypt recipient. */
export const KeyDirectoryEntrySchema = z.object({
	user_id: z.uuid(),
	public_key: z.string(),
	first_name: z.string().nullable(),
	middle_name: z.string().nullable(),
	last_name: z.string().nullable(),
	role: z.string()
});

export type KeyDirectoryEntry = z.infer<typeof KeyDirectoryEntrySchema>;

/** Row of `api.list_file_share_access()` - one existing DEK grant per file. */
export const FileShareAccessRowSchema = z.object({
	file_id: z.uuid(),
	user_id: z.uuid()
});

export type FileShareAccessRow = z.infer<typeof FileShareAccessRowSchema>;

/** The caller's own `api.user_secret` row (own-row RLS). */
export const UserSecretSchema = z.object({
	user_id: z.uuid(),
	encrypted_private_key: z.string(),
	public_key: z.string(),
	pk_salt: z.string(),
	pk_nonce: z.string(),
	recovery_encrypted_private_key: z.string(),
	recovery_salt: z.string(),
	recovery_nonce: z.string(),
	recovery_confirmed_at: z.string()
});

export type UserSecret = z.infer<typeof UserSecretSchema>;

/** One wrapped-DEK entry in the `api.register_file` payload. */
export interface DekEntryInput {
	user_id: string;
	encrypted_dek: string;
	dek_nonce: string;
	ephemeral_public_key: string;
}

/**
 * Strict allowlist of file extensions accepted by the application vault.
 * Excludes active/scriptable formats (.svg, .html, .htm, .xhtml, .xml, .js,
 * .mjs, .swf, .mht, executables) to prevent XSS via uploaded documents.
 */
export const ALLOWED_FILE_EXTENSIONS = [
	'pdf',
	'doc',
	'docx',
	'xls',
	'xlsx',
	'ppt',
	'pptx',
	'txt',
	'rtf',
	'csv',
	'odt',
	'ods',
	'png',
	'jpg',
	'jpeg',
	'gif',
	'tif',
	'tiff',
	'bmp',
	'webp',
	'zip'
] as const;

export type AllowedFileExtension = (typeof ALLOWED_FILE_EXTENSIONS)[number];

/** HTML `<input type="file" accept="...">` attribute derived from the allowlist. */
export const FILE_ACCEPT_ATTR = ALLOWED_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(',');

/**
 * Allowed MIME types for vault uploads. Browsers may report an empty string or
 * `application/octet-stream` for some office/archive extensions, which is
 * accepted only when the file extension and magic bytes also pass validation.
 */
export const ALLOWED_FILE_MIME_TYPES = [
	'application/pdf',
	'application/msword',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'application/vnd.ms-excel',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'application/vnd.ms-powerpoint',
	'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	'text/plain',
	'application/rtf',
	'text/rtf',
	'text/csv',
	'application/csv',
	'application/vnd.oasis.opendocument.text',
	'application/vnd.oasis.opendocument.spreadsheet',
	'image/png',
	'image/jpeg',
	'image/jpg',
	'image/gif',
	'image/tiff',
	'image/bmp',
	'image/x-ms-bmp',
	'image/webp',
	'application/zip',
	'application/x-zip-compressed',
	'application/octet-stream'
] as const;

const ALLOWED_EXTENSION_SET: ReadonlySet<string> = new Set(ALLOWED_FILE_EXTENSIONS);

/** Strict whitelist for the rename/metadata-update action. */
export const UpdateFileMetadataSchema = z.object({
	file_name: z
		.string()
		.trim()
		.min(1, 'File name is required.')
		.max(255, 'File name must be 255 characters or fewer.')
		.refine((name) => !containsMarkup(name), {
			message: 'File name cannot contain HTML or script tags.'
		})
		.refine(
			(name) => {
				const dot = name.lastIndexOf('.');
				if (dot <= 0 || dot === name.length - 1) return false;
				return ALLOWED_EXTENSION_SET.has(name.slice(dot + 1).toLowerCase());
			},
			{ message: 'This file type is not allowed.' }
		)
});

export type UpdateFileMetadataPayload = z.infer<typeof UpdateFileMetadataSchema>;

/** Audit event types for file operations (client- and server-side writes). */
export const FILE_AUDIT_EVENTS = {
	upload: 'UPLOAD_FILE',
	decrypt: 'DECRYPT_FILE',
	share: 'SHARE_FILE',
	archive: 'ARCHIVE_FILE'
} as const;

/** Result shape used by every crypto orchestration helper. */
export type CryptoResult<T = undefined> =
	| (T extends undefined ? { success: true } : { success: true; data: T })
	| { success: false; error: string };

/** Supabase Storage bucket holding encrypted application file blobs. */
export const FILE_BUCKET = 'application-files';

/**
 * Maximum plaintext file size accepted for upload (50 MiB). Enforced BEFORE
 * encryption: the whole file is buffered into WASM memory, so oversize files
 * must be rejected before their bytes are ever read.
 */
export const MAX_FILE_SIZE_BYTES = 50 * 1024 ** 2;

/**
 * Hard cap on the number of files that can be staged for a single intake.
 * Prevents a user from exhausting storage and processing budget with unbounded
 * uploads (mirrors the per-file size gate in `MAX_FILE_SIZE_BYTES`).
 */
export const MAX_FILES_PER_INTAKE = 50;

/** Schema for client profile rows fetched on the /files page with application teams. */
export const ClientProfileWithAppsSchema = z.object({
	client_id: z.uuid(),
	is_individual: z.boolean(),
	first_name: z.string(),
	middle_name: z.string().nullable(),
	last_name: z.string(),
	email: z.string().nullable(),
	mobile_number: z.string().nullable(),
	nationality: z.string().nullable(),
	company_name: z.string().nullable(),
	company_address: z.string().nullable(),
	created_at: z.string(),
	updated_at: z.string(),
	ip_applications: z
		.array(
			z.object({
				team_assigned: z.string().nullable()
			})
		)
		.default([]),
	applications_count: z.number().int().nonnegative().default(0),
	files_count: z.number().int().nonnegative().default(0),
	storage_used_bytes: z.number().nonnegative().default(0)
});

export type ClientProfileWithApps = z.infer<typeof ClientProfileWithAppsSchema>;

/** Schema for parsing api.get_client_folder_stats() RPC output rows. */
export const ClientFolderStatsSchema = z.object({
	client_id: z.uuid(),
	applications_count: z.union([z.number(), z.string().transform((v) => Number(v))]),
	files_count: z.union([z.number(), z.string().transform((v) => Number(v))]),
	storage_used_bytes: z.union([z.number(), z.string().transform((v) => Number(v))])
});

export type ClientFolderStats = z.infer<typeof ClientFolderStatsSchema>;

/** Schema for parsing api.get_storage_metrics() RPC output. */
export const StorageMetricsRpcSchema = z.object({
	storage_size_bytes: z.union([z.number(), z.string().transform((v) => Number(v))]),
	total_files_count: z.union([z.number(), z.string().transform((v) => Number(v))])
});

export interface StorageMetrics {
	storageSizeBytes: number;
	totalFilesCount: number;
}

export type ViewMode = 'grid' | 'list';
export type TypeFilter = 'all' | 'individual' | 'company';
export type SortColumn = 'name' | 'applications' | 'files' | 'storage_used' | 'created_at';
export type SortDirection = 'asc' | 'desc';

export const SORTABLE_COLUMNS: SortColumn[] = [
	'name',
	'applications',
	'files',
	'storage_used',
	'created_at'
];

export const SORTABLE_COLUMN_LABELS: Record<SortColumn, string> = {
	name: 'Client Name',
	applications: 'Applications Count',
	files: 'Files Count',
	storage_used: 'Storage Used',
	created_at: 'Created Date'
};

export interface FolderSort {
	column: SortColumn;
	dir: SortDirection;
}

export const DEFAULT_FOLDER_SORTS: FolderSort[] = [{ column: 'created_at', dir: 'desc' }];

export function serializeFolderSorts(sorts: FolderSort[]): string | null {
	if (sorts.length === 0) return null;
	const serialized = sorts.map((s) => `${s.column}.${s.dir}`).join(',');
	const fallback = DEFAULT_FOLDER_SORTS.map((s) => `${s.column}.${s.dir}`).join(',');
	return serialized === fallback ? null : serialized;
}

export function parseFolderSorts(raw: string | null): FolderSort[] {
	if (!raw) return [];
	const items: FolderSort[] = [];
	for (const chunk of raw.split(',')) {
		const [col, dir] = chunk.trim().split('.');
		if (
			(col === 'name' ||
				col === 'applications' ||
				col === 'files' ||
				col === 'storage_used' ||
				col === 'created_at') &&
			(dir === 'asc' || dir === 'desc')
		) {
			items.push({ column: col as SortColumn, dir: dir as SortDirection });
		}
	}
	return items;
}

// ─── Client vault page (/files/[id]) ─────────────────────────────────────────

/**
 * Lean client profile row for the vault header. Field selection mirrors the
 * columns `getClientDisplayName` needs plus the contact stats the hero shows.
 */
export const ClientVaultProfileSchema = z.object({
	client_id: z.uuid(),
	is_individual: z.boolean(),
	first_name: z.string(),
	middle_name: z.string().nullable(),
	last_name: z.string(),
	email: z.string().nullable(),
	mobile_number: z.string().nullable(),
	nationality: z.string().nullable(),
	company_name: z.string().nullable(),
	company_address: z.string().nullable(),
	created_at: z.string(),
	updated_at: z.string()
});

export type ClientVaultProfile = z.infer<typeof ClientVaultProfileSchema>;

/**
 * Application row backing one vault section. Richer than `ClientFiling`, because
 * the dropzone needs `team_assigned` to resolve auto-share recipients.
 */
export const ClientVaultApplicationSchema = z.object({
	application_id: z.uuid(),
	application_number: z.string().nullable(),
	title_of_invention: z.string(),
	status: z.enum(APPLICATION_STATUS),
	filling_date: z.string().nullable(),
	team_assigned: z.string().nullable(),
	created_at: z.string(),
	type_of_invention: z.object({ id: z.number().int(), name: z.string() }).nullable().optional()
});

export type ClientVaultApplication = z.infer<typeof ClientVaultApplicationSchema>;

/** Sortable file columns inside vault sections (client-side ordering). */
export const VAULT_SORTABLE_COLUMNS = ['name', 'created_at', 'size', 'current_version'] as const;

export type VaultSortColumn = (typeof VAULT_SORTABLE_COLUMNS)[number];

export interface VaultFileSort {
	column: VaultSortColumn;
	dir: SortDirection;
}

export const VAULT_SORT_COLUMN_LABELS: Record<VaultSortColumn, string> = {
	name: 'File Name',
	created_at: 'Date Uploaded',
	size: 'File Size',
	current_version: 'Version'
};

export const DEFAULT_VAULT_SORT: VaultFileSort = { column: 'created_at', dir: 'desc' };

/** One in-flight dropzone upload, shown in the upload tray. */
export interface VaultUploadTask {
	id: string;
	applicationId: string;
	applicationTitle: string;
	fileName: string;
	size: number;
	status: 'encrypting' | 'done' | 'error';
	error?: string;
}

// ─── Vault realtime (application:<id>:files broadcast) ──────────────────────

/** Write operations the file realtime triggers report (mirrors TG_OP). */
export const VAULT_FILE_EVENT_OPS = ['INSERT', 'UPDATE', 'DELETE'] as const;

/**
 * Realtime envelope pushed by `private.broadcast_file_change()` /
 * `private.broadcast_file_access_change()` over the per-application private
 * channel (`application:<id>:files`). Slim by design (a ping, not a row):
 * the workspace debounces arrival into a server-load refetch, so every cell
 * still arrives through RLS.
 */
export const VaultFileEventBroadcastSchema = z.object({
	event: z.literal('files_changed'),
	payload: z.object({
		file_id: z.uuid(),
		application_id: z.uuid(),
		/** 'metadata' = the file row changed; 'access' = a DEK grant changed. */
		kind: z.enum(['metadata', 'access']),
		op: z.enum(VAULT_FILE_EVENT_OPS)
	})
});

export type VaultFileEventBroadcast = z.infer<typeof VaultFileEventBroadcastSchema>;

/** Realtime topic carrying the file-list pings of one application section. */
export function filesRealtimeTopic(applicationId: string): string {
	return `application:${applicationId}:files`;
}
