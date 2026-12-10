import { z } from 'zod';
import { APPLICATION_STATUS } from '$lib/features/applications/types';

// ─── Tasks ──────────────────────────────────────────────────────────────────

/** Row shape of `api.application_tasks` (assignee + due date added 2026-08-06). */
export const ApplicationTaskSchema = z.object({
	task_id: z.uuid(),
	application_id: z.uuid(),
	title: z.string(),
	description: z.string().nullable(),
	is_completed: z.boolean(),
	completed_by: z.uuid().nullable(),
	completed_at: z.string().nullable(),
	created_by: z.uuid(),
	created_at: z.string(),
	assigned_to: z.uuid().nullable(),
	due_date: z.string().nullable()
});

export type ApplicationTask = z.infer<typeof ApplicationTaskSchema>;

// ─── Staff name directory (api.list_user_names) ──────────────────────────────

export const UserNameRecordSchema = z.object({
	user_id: z.uuid(),
	first_name: z.string().nullable(),
	middle_name: z.string().nullable(),
	last_name: z.string().nullable(),
	role: z.string(),
	is_active: z.boolean()
});

export type UserNameRecord = z.infer<typeof UserNameRecordSchema>;

/** Per-user display record passed down to cards (audit-style short + full name). */
export interface TimelineUserInfo {
	/** "F. M. Last" - matches audit-log name formatting. */
	short: string;
	/** "First Last" - used in popovers and assignee pickers. */
	full: string;
	role: string;
}

export type TimelineUserMap = Record<string, TimelineUserInfo>;

// ─── Filters / sorting ───────────────────────────────────────────────────────

/** 'overdue' is a computed filter (deadline < today AND status ≠ Completed), not a DB status. */
export type TimelineStatusFilter = (typeof APPLICATION_STATUS)[number] | 'overdue' | 'all';

export type TimelineView = 'list' | 'calendar';

export const TIMELINE_SORTABLE_COLUMNS = [
	'deadline',
	'created_at',
	'title_of_invention',
	'client',
	'status'
] as const;

export type TimelineSortColumn = (typeof TIMELINE_SORTABLE_COLUMNS)[number];

export interface TimelineSort {
	column: TimelineSortColumn;
	dir: 'asc' | 'desc';
}

/** Timeline default: cases with the nearest statutory deadline first (nulls last). */
export const DEFAULT_TIMELINE_SORTS: TimelineSort[] = [{ column: 'deadline', dir: 'asc' }];

export const TIMELINE_SORT_LABELS: Record<TimelineSortColumn, string> = {
	deadline: 'Deadline',
	created_at: 'Date Created',
	title_of_invention: 'Title',
	client: 'Client',
	status: 'Status'
};

/**
 * Serializes the sort stack to the `column:dir,column:dir` URL format.
 * Returns null for the default stack so the param stays out of the URL.
 */
export function serializeTimelineSorts(sorts: TimelineSort[]): string | null {
	if (sorts.length === 0) return null;
	const serialized = sorts.map((s) => `${s.column}:${s.dir}`).join(',');
	const fallback = DEFAULT_TIMELINE_SORTS.map((s) => `${s.column}:${s.dir}`).join(',');
	return serialized === fallback ? null : serialized;
}

// ─── Calendar view ───────────────────────────────────────────────────────────

/** Minimal application shape the month grid renders (keeps the payload lean). */
export const CalendarApplicationSchema = z.object({
	application_id: z.uuid(),
	title_of_invention: z.string(),
	status: z.enum(APPLICATION_STATUS),
	deadline: z.string().nullable(),
	team_assigned: z.string().nullable()
});

export type CalendarApplication = z.infer<typeof CalendarApplicationSchema>;

// ─── Action payload schemas (strict - mass-assignment guard) ─────────────────

const DateColumnSchema = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date')
	.nullable();

export const AddTaskSchema = z
	.object({
		application_id: z.uuid(),
		title: z.string().trim().min(1, 'Title is required').max(200),
		description: z.string().trim().max(2000).nullable(),
		assigned_to: z.uuid().nullable(),
		due_date: DateColumnSchema
	})
	.strict();

export type AddTaskPayload = z.infer<typeof AddTaskSchema>;

export const UpdateTimelineStatusSchema = z
	.object({
		application_id: z.uuid(),
		status: z.enum(APPLICATION_STATUS)
	})
	.strict();

export const SaveTimelineRemarksSchema = z
	.object({
		application_id: z.uuid(),
		remarks: z.string().trim().max(5000)
	})
	.strict();

export const TaskIdSchema = z.object({ task_id: z.uuid() }).strict();
