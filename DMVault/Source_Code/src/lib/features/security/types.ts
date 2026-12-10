import { z } from 'zod';

/** One active row from `api.list_blocked_ips()`. */
export const BlockedIpEntrySchema = z.object({
	id: z.uuid(),
	ip_address: z.string(),
	reason: z.string(),
	blocked_by: z.uuid().nullable(),
	blocked_by_name: z.string().nullable(),
	source_log_id: z.uuid().nullable(),
	created_at: z.string(),
	expires_at: z.string().nullable()
});

export type BlockedIpEntry = z.infer<typeof BlockedIpEntrySchema>;

/** Form payload for the Security page unblock confirmation dialog. */
export const UnblockIpSchema = z
	.object({
		block_id: z.uuid()
	})
	.strict();

export type UnblockIpPayload = z.infer<typeof UnblockIpSchema>;

/** Detection statuses copied from `file_integrity_scan_results`. */
export const FILE_FINDING_KINDS = ['mismatch', 'missing', 'error'] as const;
export type FileFindingKind = (typeof FILE_FINDING_KINDS)[number];

export const FILE_FINDING_STATUSES = [
	'open',
	'quarantined',
	'restoring',
	'resolved',
	'dismissed'
] as const;
export type FileFindingStatus = (typeof FILE_FINDING_STATUSES)[number];

export const FILE_FINDING_RESOLUTIONS = [
	'released',
	'restored_from_backup',
	'verification_passed',
	'dismissed'
] as const;
export type FileFindingResolution = (typeof FILE_FINDING_RESOLUTIONS)[number];

export const FILE_FINDING_KIND_LABELS: Record<FileFindingKind, string> = {
	mismatch: 'Hash Mismatch',
	missing: 'Blob Missing',
	error: 'Scan Error'
};

export const FILE_FINDING_STATUS_LABELS: Record<FileFindingStatus, string> = {
	open: 'Open',
	quarantined: 'Quarantined',
	restoring: 'Restoring',
	resolved: 'Resolved',
	dismissed: 'Dismissed'
};

/** Row of `api.list_file_integrity_findings()`. */
export const FileIntegrityFindingSchema = z.object({
	finding_id: z.uuid(),
	file_id: z.uuid().nullable(),
	application_id: z.uuid().nullable(),
	file_name: z.string(),
	storage_path: z.string(),
	version: z.number().int(),
	kind: z.enum(FILE_FINDING_KINDS),
	expected_hash: z.string().nullable(),
	actual_hash: z.string().nullable(),
	first_detected_at: z.string(),
	last_detected_at: z.string(),
	detection_count: z.number().int(),
	status: z.enum(FILE_FINDING_STATUSES),
	resolution: z.enum(FILE_FINDING_RESOLUTIONS).nullable(),
	resolution_note: z.string().nullable(),
	restore_backup_folder: z.string().nullable(),
	resolved_by: z.uuid().nullable(),
	resolved_by_name: z.string().nullable(),
	resolved_at: z.string().nullable(),
	quarantined_at: z.string().nullable(),
	quarantined_by: z.uuid().nullable(),
	quarantined_by_name: z.string().nullable(),
	quarantine_reason: z.string().nullable(),
	created_at: z.string(),
	updated_at: z.string()
});

export type FileIntegrityFinding = z.infer<typeof FileIntegrityFindingSchema>;

/** Row of `api.file_integrity_backup_checks`. */
export const FileIntegrityBackupCheckSchema = z.object({
	check_id: z.uuid(),
	finding_id: z.uuid(),
	file_id: z.uuid().nullable(),
	backup_folder: z.string(),
	storage_path: z.string(),
	expected_hash: z.string(),
	actual_hash: z.string().nullable(),
	matches_expected: z.boolean().nullable(),
	error_message: z.string().nullable(),
	checked_at: z.string()
});

export type FileIntegrityBackupCheck = z.infer<typeof FileIntegrityBackupCheckSchema>;

const NOTE_MIN = 5;
const NOTE_MAX = 1000;

/** Quarantine payload — the reason is shown in the audit trail and table. */
export const QuarantineFindingSchema = z
	.object({
		finding_id: z.uuid(),
		reason: z.string().trim().min(NOTE_MIN).max(500)
	})
	.strict();

/** Release payload — required note documents why access was restored. */
export const ReleaseFindingSchema = z
	.object({
		finding_id: z.uuid(),
		note: z.string().trim().min(NOTE_MIN).max(NOTE_MAX)
	})
	.strict();

/** Dismiss payload — required note; dismissal also lifts an active quarantine. */
export const DismissFindingSchema = z
	.object({
		finding_id: z.uuid(),
		note: z.string().trim().min(10).max(NOTE_MAX)
	})
	.strict();

/** R2 snapshot folders are ISO dates ("2026-11-01") produced by backup.yml. */
export const SECURITY_BACKUP_FOLDER_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Restore payload — the folder is validated against completed backup logs. */
export const RestoreFindingSchema = z
	.object({
		finding_id: z.uuid(),
		backup_folder: z.string().regex(SECURITY_BACKUP_FOLDER_PATTERN)
	})
	.strict();

/** Backup-check payload — verifies an R2 snapshot copy before allowing restore. */
export const CheckBackupFindingSchema = z
	.object({
		finding_id: z.uuid(),
		backup_folder: z.string().regex(SECURITY_BACKUP_FOLDER_PATTERN)
	})
	.strict();

export type QuarantineFindingPayload = z.infer<typeof QuarantineFindingSchema>;
export type ReleaseFindingPayload = z.infer<typeof ReleaseFindingSchema>;
export type DismissFindingPayload = z.infer<typeof DismissFindingSchema>;
export type RestoreFindingPayload = z.infer<typeof RestoreFindingSchema>;
export type CheckBackupFindingPayload = z.infer<typeof CheckBackupFindingSchema>;
