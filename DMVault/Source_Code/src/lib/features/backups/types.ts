import { z } from 'zod';

/** Row of `api.backup_logs`. */
export const BackupLogSchema = z.object({
	id: z.uuid(),
	created_at: z.string(),
	backup_type: z.string(),
	status: z.string(),
	db_file_name: z.string().nullable(),
	db_file_size: z.number().nullable(),
	storage_size: z.number().nullable(),
	duration_seconds: z.number().nullable(),
	error_message: z.string().nullable(),
	triggered_by: z.uuid().nullable(),
	completed_at: z.string().nullable()
});

export type BackupLog = z.infer<typeof BackupLogSchema>;

/** Rows per page in the backup history table. */
export const BACKUP_LOG_PAGE_SIZE = 10;

/** Automation cadences offered by the schedule card. */
export const BACKUP_FREQUENCIES = ['daily', 'weekly', 'monthly'] as const;
export type BackupFrequency = (typeof BACKUP_FREQUENCIES)[number];

/** Row of `api.backup_schedule` (singleton, id = 1). */
export const BackupScheduleSchema = z.object({
	id: z.number().int(),
	frequency: z.enum(BACKUP_FREQUENCIES),
	day_of_week: z.number().int().min(1).max(7),
	day_of_month: z.number().int().min(1).max(28),
	enabled: z.boolean(),
	updated_by: z.uuid().nullable(),
	updated_at: z.string()
});

export type BackupSchedule = z.infer<typeof BackupScheduleSchema>;

/** Editable schedule values, the shape the schedule card binds to. */
export interface BackupScheduleFields {
	frequency: BackupFrequency;
	day_of_week: number;
	day_of_month: number;
	enabled: boolean;
}

/**
 * Strict payload for the updateSchedule action - a mass-assignment guard:
 * only these four fields may ever be written to backup_schedule.
 * All values arrive as form strings; `enabled` is 'true'/'false'.
 */
export const UpdateBackupScheduleSchema = z
	.object({
		frequency: z.enum(BACKUP_FREQUENCIES),
		day_of_week: z.coerce.number().int().min(1).max(7),
		day_of_month: z.coerce.number().int().min(1).max(28),
		enabled: z.enum(['true', 'false']).transform((value) => value === 'true')
	})
	.strict();

export type UpdateBackupScheduleInput = z.infer<typeof UpdateBackupScheduleSchema>;

/** R2 snapshot folders are ISO dates ("2026-08-06") produced by backup.yml. */
export const BACKUP_FOLDER_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Selectable restore target in the disaster-recovery card. */
export interface BackupSnapshotOption {
	folder: string;
	label: string;
}
