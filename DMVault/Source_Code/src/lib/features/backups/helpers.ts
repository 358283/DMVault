import { formatBytes, formatDate, formatTime } from '$lib/utils/formatter';
import type {
	BackupFrequency,
	BackupLog,
	BackupScheduleFields,
	BackupSnapshotOption
} from './types';

/**
 * Fixed run slot, mirrors the cron in `.github/workflows/backup.yml`
 * (02:00 UTC = 10:00 Asia/Manila). The workflow fires nightly; the schedule
 * row decides which nights actually execute.
 */
export const BACKUP_RUN_HOUR_UTC = 2;

export const FREQUENCY_LABELS: Record<BackupFrequency, string> = {
	daily: 'Daily',
	weekly: 'Weekly',
	monthly: 'Monthly'
};

/** ISO-8601 labels; index matches `day_of_week` (1 = Monday … 7 = Sunday). */
export const DAY_OF_WEEK_LABELS: Record<number, string> = {
	1: 'Monday',
	2: 'Tuesday',
	3: 'Wednesday',
	4: 'Thursday',
	5: 'Friday',
	6: 'Saturday',
	7: 'Sunday'
};

/** ISO-8601 day of week for a UTC instant: 1 = Monday … 7 = Sunday. */
export function isoDayOfWeek(date: Date): number {
	const dow = date.getUTCDay();
	return dow === 0 ? 7 : dow;
}

/** True when a backup should execute on the given UTC day under the rule. */
export function isBackupDue(rule: BackupScheduleFields, day: Date): boolean {
	if (!rule.enabled) return false;
	switch (rule.frequency) {
		case 'daily':
			return true;
		case 'weekly':
			return isoDayOfWeek(day) === rule.day_of_week;
		case 'monthly':
			return day.getUTCDate() === rule.day_of_month;
	}
}

/**
 * Next execution instant (02:00 UTC on the next due day), or null when paused.
 * Scans forward at most 40 days, covers every weekly/monthly rule, and
 * `day_of_month` is capped at 28 so no month is skipped.
 */
export function computeNextRun(rule: BackupScheduleFields, from: Date = new Date()): Date | null {
	if (!rule.enabled) return null;
	for (let offset = 0; offset <= 40; offset++) {
		const candidate = new Date(
			Date.UTC(
				from.getUTCFullYear(),
				from.getUTCMonth(),
				from.getUTCDate() + offset,
				BACKUP_RUN_HOUR_UTC,
				0,
				0,
				0
			)
		);
		if (candidate.getTime() <= from.getTime()) continue;
		if (isBackupDue(rule, candidate)) return candidate;
	}
	return null;
}

/** "Every Monday · 10:00 AM", run time renders in the viewer's locale. */
export function scheduleSummary(rule: BackupScheduleFields): string {
	const time = runTimeLabel();
	switch (rule.frequency) {
		case 'daily':
			return `Every day · ${time}`;
		case 'weekly':
			return `Every ${DAY_OF_WEEK_LABELS[rule.day_of_week] ?? '?'} · ${time}`;
		case 'monthly':
			return `Day ${rule.day_of_month} of the month · ${time}`;
	}
}

/** Localized wall-clock label of the fixed 02:00 UTC run slot (e.g. "10:00 AM"). */
export function runTimeLabel(): string {
	const at = new Date(Date.UTC(2000, 0, 1, BACKUP_RUN_HOUR_UTC, 0));
	return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

export type BackupStatusTone = 'success' | 'danger' | 'info' | 'neutral';

/** Maps a backup status onto banner/badge styling. */
export function statusTone(status: string): BackupStatusTone {
	switch (status) {
		case 'completed':
			return 'success';
		case 'failed':
			return 'danger';
		case 'pending':
		case 'running':
			return 'info';
		default:
			return 'neutral';
	}
}

/** "completed" → "Completed". */
export function statusLabel(status: string): string {
	return status.charAt(0).toUpperCase() + status.slice(1);
}

/** R2 snapshot folder of a log row ("2026-08-06/db_backup.dump" → "2026-08-06"). */
export function backupFolderOf(log: BackupLog): string | null {
	const folder = log.db_file_name?.split('/')[0];
	return folder ? folder : null;
}

/** "45s" / "2m 10s"; null-safe. */
export function formatDuration(seconds: number | null): string {
	if (seconds === null || seconds === undefined) return 'N/A';
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

/** True when the draft differs from the saved schedule (dirty tracking). */
export function isScheduleDirty(saved: BackupScheduleFields, draft: BackupScheduleFields): boolean {
	return (
		saved.frequency !== draft.frequency ||
		saved.day_of_week !== draft.day_of_week ||
		saved.day_of_month !== draft.day_of_month ||
		saved.enabled !== draft.enabled
	);
}

/** Old→new diff of the tracked schedule fields, for the audit `changes` column. */
export function computeScheduleChanges(
	current: BackupScheduleFields,
	next: BackupScheduleFields
): Record<string, { old: unknown; new: unknown }> {
	const changes: Record<string, { old: unknown; new: unknown }> = {};
	if (current.frequency !== next.frequency) {
		changes.frequency = { old: current.frequency, new: next.frequency };
	}
	if (current.day_of_week !== next.day_of_week) {
		changes.day_of_week = { old: current.day_of_week, new: next.day_of_week };
	}
	if (current.day_of_month !== next.day_of_month) {
		changes.day_of_month = { old: current.day_of_month, new: next.day_of_month };
	}
	if (current.enabled !== next.enabled) {
		changes.enabled = { old: current.enabled, new: next.enabled };
	}
	return changes;
}

/**
 * Restore targets for the recovery card: completed runs with an uploaded dump,
 * deduped by R2 folder (logs arrive newest-first, so the first occurrence wins).
 */
export function buildSnapshotOptions(logs: BackupLog[]): BackupSnapshotOption[] {
	const seen = new Set<string>();
	const options: BackupSnapshotOption[] = [];
	for (const log of logs) {
		if (log.status !== 'completed') continue;
		const folder = backupFolderOf(log);
		if (!folder || seen.has(folder)) continue;
		seen.add(folder);
		options.push({
			folder,
			label: `${formatDate(log.created_at)} · ${formatTime(log.created_at)} - DB ${formatBytes(log.db_file_size)} / Files ${formatBytes(log.storage_size)}`
		});
	}
	return options;
}
