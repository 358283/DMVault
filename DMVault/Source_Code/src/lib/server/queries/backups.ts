import type { SupabaseClient } from '@supabase/supabase-js';
import {
	BACKUP_LOG_PAGE_SIZE,
	BackupLogSchema,
	BackupScheduleSchema,
	type BackupLog,
	type BackupSchedule
} from '$lib/features/backups/types';

export interface BackupLogPageParams {
	page: number;
	pageSize: number;
}

export interface BackupLogPage {
	logs: BackupLog[];
	totalCount: number;
	pageCount: number;
}

/**
 * Parses the history table's URL pagination. Only `page` is user-selectable;
 * the page size is fixed so one request can never ask for an unbounded range.
 */
export function parseBackupLogQuery(searchParams: URLSearchParams): BackupLogPageParams {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
	return { page, pageSize: BACKUP_LOG_PAGE_SIZE };
}

/** Resilient row-by-row parsing — one malformed row never blanks the table. */
function parseBackupLogRows(rows: readonly unknown[]): BackupLog[] {
	return rows
		.map((row) => BackupLogSchema.safeParse(row))
		.filter((result) => result.success)
		.map((result) => result.data);
}

/** Fetches the newest 50 backup execution logs. RLS gates rows to `settings.view`. */
export async function fetchBackupLogs(supabase: SupabaseClient): Promise<BackupLog[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('backup_logs')
		.select('*')
		.order('created_at', { ascending: false })
		.limit(50);

	if (error) throw new Error(`Failed to load backup logs: ${error.message}`);

	return parseBackupLogRows(data ?? []);
}

/** Fetches one page of backup execution history, newest first, with a total count. */
export async function fetchBackupLogPage(
	supabase: SupabaseClient,
	{ page, pageSize }: BackupLogPageParams
): Promise<BackupLogPage> {
	const from = (page - 1) * pageSize;
	const { data, error, count } = await supabase
		.schema('api')
		.from('backup_logs')
		.select('*', { count: 'exact' })
		.order('created_at', { ascending: false })
		.range(from, from + pageSize - 1);

	if (error) throw new Error(`Failed to load backup logs: ${error.message}`);

	const totalCount = count ?? 0;
	return {
		logs: parseBackupLogRows(data ?? []),
		totalCount,
		pageCount: Math.max(1, Math.ceil(totalCount / pageSize))
	};
}

/** Fetches the singleton backup schedule row (id = 1). RLS gates to `settings.view`. */
export async function fetchBackupSchedule(
	supabase: SupabaseClient
): Promise<BackupSchedule | null> {
	const { data, error } = await supabase
		.schema('api')
		.from('backup_schedule')
		.select('*')
		.eq('id', 1)
		.maybeSingle();

	if (error) throw new Error(`Failed to load backup schedule: ${error.message}`);
	if (!data) return null;

	const parsed = BackupScheduleSchema.safeParse(data);
	if (!parsed.success) throw new Error('Backup schedule row failed validation.');
	return parsed.data;
}
