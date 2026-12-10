import { describe, expect, it } from 'vitest';
import {
	backupFolderOf,
	buildSnapshotOptions,
	computeNextRun,
	computeScheduleChanges,
	formatDuration,
	isBackupDue,
	isScheduleDirty,
	isoDayOfWeek,
	runTimeLabel,
	scheduleSummary,
	statusLabel,
	statusTone
} from './helpers';
import type { BackupLog, BackupScheduleFields } from './types';

// ─── Fixtures ────────────────────────────────────────────────────────────────

// 2026-08-03 is a Monday; 2026-08-06 is a Thursday (UTC).
const MONDAY = new Date('2026-08-03T00:00:00.000Z');
const THURSDAY = new Date('2026-08-06T00:00:00.000Z');

const dailyRule: BackupScheduleFields = {
	frequency: 'daily',
	day_of_week: 1,
	day_of_month: 1,
	enabled: true
};

const weeklyMondayRule: BackupScheduleFields = { ...dailyRule, frequency: 'weekly' };

const monthly15Rule: BackupScheduleFields = {
	...dailyRule,
	frequency: 'monthly',
	day_of_month: 15
};

// ─── isoDayOfWeek ────────────────────────────────────────────────────────────

describe('isoDayOfWeek', () => {
	it('maps Monday to 1 and Sunday to 7', () => {
		expect(isoDayOfWeek(MONDAY)).toBe(1);
		expect(isoDayOfWeek(THURSDAY)).toBe(4);
		expect(isoDayOfWeek(new Date('2026-08-09T00:00:00.000Z'))).toBe(7); // Sunday
	});
});

// ─── isBackupDue ─────────────────────────────────────────────────────────────

describe('isBackupDue', () => {
	it('daily rule is due every day', () => {
		expect(isBackupDue(dailyRule, MONDAY)).toBe(true);
		expect(isBackupDue(dailyRule, THURSDAY)).toBe(true);
	});

	it('weekly rule is due only on the matching ISO weekday', () => {
		expect(isBackupDue(weeklyMondayRule, MONDAY)).toBe(true);
		expect(isBackupDue(weeklyMondayRule, THURSDAY)).toBe(false);
	});

	it('monthly rule is due only on the matching day of month', () => {
		expect(isBackupDue(monthly15Rule, new Date('2026-08-15T00:00:00.000Z'))).toBe(true);
		expect(isBackupDue(monthly15Rule, new Date('2026-08-16T00:00:00.000Z'))).toBe(false);
	});

	it('disabled rule is never due', () => {
		expect(isBackupDue({ ...dailyRule, enabled: false }, MONDAY)).toBe(false);
		expect(isBackupDue({ ...weeklyMondayRule, enabled: false }, MONDAY)).toBe(false);
	});
});

// ─── computeNextRun ──────────────────────────────────────────────────────────

describe('computeNextRun', () => {
	it('daily: returns today when the run slot is still ahead', () => {
		const from = new Date('2026-08-06T01:00:00.000Z');
		expect(computeNextRun(dailyRule, from)?.toISOString()).toBe('2026-08-06T02:00:00.000Z');
	});

	it('daily: rolls to tomorrow once the run slot has passed', () => {
		const from = new Date('2026-08-06T10:30:00.000Z');
		expect(computeNextRun(dailyRule, from)?.toISOString()).toBe('2026-08-07T02:00:00.000Z');
	});

	it('daily: exactly at the run slot counts as passed', () => {
		const from = new Date('2026-08-06T02:00:00.000Z');
		expect(computeNextRun(dailyRule, from)?.toISOString()).toBe('2026-08-07T02:00:00.000Z');
	});

	it('weekly: skips ahead to the next matching weekday', () => {
		const from = new Date('2026-08-05T09:00:00.000Z'); // Wednesday
		expect(computeNextRun(weeklyMondayRule, from)?.toISOString()).toBe('2026-08-10T02:00:00.000Z');
	});

	it('weekly: same weekday before the run slot runs today', () => {
		const thursdayRule: BackupScheduleFields = { ...weeklyMondayRule, day_of_week: 4 };
		const from = new Date('2026-08-06T01:00:00.000Z'); // Thursday, before 02:00
		expect(computeNextRun(thursdayRule, from)?.toISOString()).toBe('2026-08-06T02:00:00.000Z');
	});

	it('weekly: same weekday after the run slot waits a full week', () => {
		const thursdayRule: BackupScheduleFields = { ...weeklyMondayRule, day_of_week: 4 };
		const from = new Date('2026-08-06T03:00:00.000Z'); // Thursday, after 02:00
		expect(computeNextRun(thursdayRule, from)?.toISOString()).toBe('2026-08-13T02:00:00.000Z');
	});

	it('monthly: next matching day of month', () => {
		const from = new Date('2026-08-10T00:00:00.000Z');
		expect(computeNextRun(monthly15Rule, from)?.toISOString()).toBe('2026-08-15T02:00:00.000Z');
	});

	it('monthly: rolls into the next month after the day passes', () => {
		const from = new Date('2026-08-15T02:00:00.000Z');
		expect(computeNextRun(monthly15Rule, from)?.toISOString()).toBe('2026-09-15T02:00:00.000Z');
	});

	it('monthly: day 28 exists in short months (Feb 2026)', () => {
		const rule: BackupScheduleFields = { ...dailyRule, frequency: 'monthly', day_of_month: 28 };
		const from = new Date('2026-01-30T12:00:00.000Z');
		expect(computeNextRun(rule, from)?.toISOString()).toBe('2026-02-28T02:00:00.000Z');
	});

	it('monthly: rolls across the year boundary', () => {
		const rule: BackupScheduleFields = { ...dailyRule, frequency: 'monthly', day_of_month: 1 };
		const from = new Date('2026-12-31T23:00:00.000Z');
		expect(computeNextRun(rule, from)?.toISOString()).toBe('2027-01-01T02:00:00.000Z');
	});

	it('returns null when the schedule is paused', () => {
		expect(computeNextRun({ ...dailyRule, enabled: false }, MONDAY)).toBeNull();
	});
});

// ─── scheduleSummary ─────────────────────────────────────────────────────────

describe('scheduleSummary', () => {
	it('summarizes each frequency with the localized run time', () => {
		const time = runTimeLabel();
		expect(scheduleSummary(dailyRule)).toBe(`Every day · ${time}`);
		expect(scheduleSummary(weeklyMondayRule)).toBe(`Every Monday · ${time}`);
		expect(scheduleSummary(monthly15Rule)).toBe(`Day 15 of the month · ${time}`);
	});
});

// ─── status + log helpers ────────────────────────────────────────────────────

describe('statusTone / statusLabel', () => {
	it('maps statuses to tones', () => {
		expect(statusTone('completed')).toBe('success');
		expect(statusTone('failed')).toBe('danger');
		expect(statusTone('pending')).toBe('info');
		expect(statusTone('running')).toBe('info');
		expect(statusTone('mystery')).toBe('neutral');
	});

	it('capitalizes labels', () => {
		expect(statusLabel('completed')).toBe('Completed');
	});
});

describe('backupFolderOf', () => {
	const baseLog: BackupLog = {
		id: '11111111-1111-4111-8111-111111111111',
		created_at: '2026-08-06T02:00:00.000Z',
		backup_type: 'scheduled',
		status: 'completed',
		db_file_name: '2026-08-06/db_backup.dump',
		db_file_size: 1024,
		storage_size: 2048,
		duration_seconds: 42,
		error_message: null,
		triggered_by: null,
		completed_at: '2026-08-06T02:00:42.000Z'
	};

	it('extracts the dated R2 folder from the dump path', () => {
		expect(backupFolderOf(baseLog)).toBe('2026-08-06');
	});

	it('returns null when no dump file is recorded', () => {
		expect(backupFolderOf({ ...baseLog, db_file_name: null })).toBeNull();
	});
});

describe('formatDuration', () => {
	it('formats seconds, minutes, and null', () => {
		expect(formatDuration(null)).toBe('N/A');
		expect(formatDuration(45)).toBe('45s');
		expect(formatDuration(60)).toBe('1m');
		expect(formatDuration(130)).toBe('2m 10s');
	});
});

// ─── dirty tracking + audit diff ─────────────────────────────────────────────

describe('isScheduleDirty', () => {
	it('is false when the draft matches the saved schedule', () => {
		expect(isScheduleDirty(dailyRule, { ...dailyRule })).toBe(false);
	});

	it('detects any single-field change', () => {
		expect(isScheduleDirty(dailyRule, { ...dailyRule, frequency: 'weekly' })).toBe(true);
		expect(isScheduleDirty(dailyRule, { ...dailyRule, day_of_week: 5 })).toBe(true);
		expect(isScheduleDirty(dailyRule, { ...dailyRule, day_of_month: 12 })).toBe(true);
		expect(isScheduleDirty(dailyRule, { ...dailyRule, enabled: false })).toBe(true);
	});
});

describe('computeScheduleChanges', () => {
	it('returns an empty diff when nothing changed', () => {
		expect(computeScheduleChanges(dailyRule, { ...dailyRule })).toEqual({});
	});

	it('records old and new values for changed fields only', () => {
		const next: BackupScheduleFields = {
			...dailyRule,
			frequency: 'weekly',
			day_of_week: 5,
			enabled: false
		};
		expect(computeScheduleChanges(dailyRule, next)).toEqual({
			frequency: { old: 'daily', new: 'weekly' },
			day_of_week: { old: 1, new: 5 },
			enabled: { old: true, new: false }
		});
	});
});

// ─── restore snapshot options ────────────────────────────────────────────────

describe('buildSnapshotOptions', () => {
	function logRow(overrides: Partial<BackupLog>): BackupLog {
		return {
			id: '11111111-1111-4111-8111-111111111111',
			created_at: '2026-08-06T02:00:00.000Z',
			backup_type: 'scheduled',
			status: 'completed',
			db_file_name: '2026-08-06/db_backup.dump',
			db_file_size: 1024,
			storage_size: 2048,
			duration_seconds: 42,
			error_message: null,
			triggered_by: null,
			completed_at: '2026-08-06T02:00:42.000Z',
			...overrides
		};
	}

	it('keeps completed runs with an uploaded dump', () => {
		const options = buildSnapshotOptions([logRow({})]);
		expect(options).toHaveLength(1);
		expect(options[0].folder).toBe('2026-08-06');
		expect(options[0].label).toContain('Aug 6, 2026');
		expect(options[0].label).toContain('1.0 KB');
	});

	it('skips non-completed runs and rows without a dump file', () => {
		expect(
			buildSnapshotOptions([
				logRow({ status: 'failed' }),
				logRow({ status: 'running' }),
				logRow({ db_file_name: null })
			])
		).toEqual([]);
	});

	it('dedupes repeated folders, keeping the newest log first', () => {
		const options = buildSnapshotOptions([
			logRow({ created_at: '2026-08-06T05:00:00.000Z' }),
			logRow({ created_at: '2026-08-06T02:00:00.000Z' }),
			logRow({
				created_at: '2026-08-05T02:00:00.000Z',
				db_file_name: '2026-08-05/db_backup.dump'
			})
		]);
		expect(options.map((option) => option.folder)).toEqual(['2026-08-06', '2026-08-05']);
	});
});
