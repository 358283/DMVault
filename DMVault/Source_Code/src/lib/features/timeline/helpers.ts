import { formatName } from '$lib/utils/formatter';
import type { ApplicationStatus } from '$lib/features/applications/types';
import type {
	ApplicationTask,
	CalendarApplication,
	TimelineUserMap,
	UserNameRecord
} from './types';

// ─── Date primitives ─────────────────────────────────────────────────────────

/** Local calendar date as YYYY-MM-DD (date columns are timezone-free). */
export function toLocalISODate(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

export function todayLocalISO(now: Date = new Date()): string {
	return toLocalISODate(now);
}

/** Whole days from `fromISO` to `toISO` (negative when `toISO` is in the past). */
export function daysBetween(fromISO: string, toISO: string): number {
	const [fy, fm, fd] = fromISO.split('-').map(Number);
	const [ty, tm, td] = toISO.split('-').map(Number);
	return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

// ─── Deadline urgency ────────────────────────────────────────────────────────

export type DeadlineUrgency = 'overdue' | 'today' | 'soon' | 'later' | 'none';

/** Window (days after today) during which a deadline counts as "soon". */
export const DUE_SOON_DAYS = 7;

/**
 * Urgency of an application's statutory deadline. Completed cases and missing
 * deadlines are never urgent; 'soon' covers (today, today + DUE_SOON_DAYS].
 */
export function getDeadlineUrgency(
	deadline: string | null,
	status: ApplicationStatus,
	todayISO: string
): DeadlineUrgency {
	if (!deadline || status === 'Completed') return 'none';
	if (deadline < todayISO) return 'overdue';
	if (deadline === todayISO) return 'today';
	return daysBetween(todayISO, deadline) <= DUE_SOON_DAYS ? 'soon' : 'later';
}

/** True for the Overdue quick-filter pill: past deadline and not Completed. */
export function isApplicationOverdue(
	app: { deadline: string | null; status: ApplicationStatus },
	todayISO: string
): boolean {
	return getDeadlineUrgency(app.deadline, app.status, todayISO) === 'overdue';
}

/** Compact human label shown on the deadline pill / calendar chips. */
export function getDeadlineLabel(
	urgency: DeadlineUrgency,
	deadline: string | null,
	todayISO: string
): string {
	if (!deadline || urgency === 'none') return '';
	const days = daysBetween(todayISO, deadline);
	switch (urgency) {
		case 'overdue':
			return `Overdue by ${days === -1 ? '1 day' : `${-days} days`}`;
		case 'today':
			return 'Due today';
		case 'soon':
		case 'later':
			return days === 1 ? '1 day left' : `${days} days left`;
	}
}

/**
 * Countdown phrasing for the application detail page badge: "Due in 3 days",
 * "Due today", "Overdue by 2 days". Companion to `getDeadlineLabel` (which
 * keeps the timeline page's shorter "N days left" wording).
 */
export function getCountdownLabel(
	urgency: DeadlineUrgency,
	deadline: string | null,
	todayISO: string
): string {
	if (!deadline || urgency === 'none') return '';
	const days = daysBetween(todayISO, deadline);
	switch (urgency) {
		case 'overdue':
			return `Overdue by ${days === -1 ? '1 day' : `${-days} days`}`;
		case 'today':
			return 'Due today';
		case 'soon':
		case 'later':
			return days === 1 ? 'Due in 1 day' : `Due in ${days} days`;
	}
}

/** Task due-date urgency. Completed tasks are never urgent. */
export function getTaskUrgency(
	task: { due_date: string | null; is_completed: boolean },
	todayISO: string
): DeadlineUrgency {
	if (!task.due_date || task.is_completed) return 'none';
	if (task.due_date < todayISO) return 'overdue';
	if (task.due_date === todayISO) return 'today';
	return daysBetween(todayISO, task.due_date) <= DUE_SOON_DAYS ? 'soon' : 'later';
}

// ─── Staff display names ─────────────────────────────────────────────────────

/** Builds the id → display-name lookup passed to cards (short + full forms). */
export function buildTimelineUserMap(records: UserNameRecord[]): TimelineUserMap {
	const map: TimelineUserMap = {};
	for (const record of records) {
		const short = formatName(record.first_name ?? '', record.middle_name, record.last_name ?? '');
		const full = [record.first_name, record.last_name].filter(Boolean).join(' ');
		map[record.user_id] = {
			short: short || 'Unknown',
			full: full || 'Unknown',
			role: record.role
		};
	}
	return map;
}

/** Assignee picker ordering: members of the application's team first, then others. */
export function sortAssigneesForTeam(
	records: UserNameRecord[],
	teamAssigned: string | null
): UserNameRecord[] {
	return [...records].sort((a, b) => {
		const aTeam = teamAssigned !== null && a.role === teamAssigned ? 0 : 1;
		const bTeam = teamAssigned !== null && b.role === teamAssigned ? 0 : 1;
		if (aTeam !== bTeam) return aTeam - bTeam;
		return (a.first_name ?? '').localeCompare(b.first_name ?? '');
	});
}

// ─── Calendar grid ───────────────────────────────────────────────────────────

export interface CalendarDay {
	dateISO: string;
	day: number;
	inMonth: boolean;
	isToday: boolean;
}

export interface MonthRef {
	/** 4-digit year. */
	year: number;
	/** 1-based month. */
	month: number;
}

export function toMonthParam(ref: MonthRef): string {
	return `${ref.year}-${String(ref.month).padStart(2, '0')}`;
}

/** Parses `YYYY-MM`; invalid input falls back to the current month. */
export function parseMonthParam(raw: string | null, now: Date = new Date()): MonthRef {
	const match = raw?.match(/^(\d{4})-(\d{2})$/);
	if (match) {
		const year = Number(match[1]);
		const month = Number(match[2]);
		if (month >= 1 && month <= 12) return { year, month };
	}
	return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

export function shiftMonth(ref: MonthRef, delta: number): MonthRef {
	const index = ref.year * 12 + (ref.month - 1) + delta;
	return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/**
 * Builds a fixed 6×7 grid (42 cells, Sunday start) covering `ref`'s month.
 * The fixed height keeps the layout stable across month navigation.
 */
export function buildCalendarGrid(ref: MonthRef, todayISO: string): CalendarDay[] {
	const first = new Date(ref.year, ref.month - 1, 1);
	// Sunday = 0 … Saturday = 6 → cells before the 1st
	const offset = first.getDay();
	const start = new Date(ref.year, ref.month - 1, 1 - offset);
	return Array.from({ length: 42 }, (_, i) => {
		const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
		const dateISO = toLocalISODate(date);
		return {
			dateISO,
			day: date.getDate(),
			inMonth: date.getMonth() === ref.month - 1,
			isToday: dateISO === todayISO
		};
	});
}

/** Inclusive [from, to] date range the grid covers (drives the DB query). */
export function gridRange(grid: CalendarDay[]): { from: string; to: string } {
	return { from: grid[0].dateISO, to: grid[grid.length - 1].dateISO };
}

// ─── Calendar entries ────────────────────────────────────────────────────────

export interface CalendarDeadlineEntry {
	kind: 'deadline';
	app: CalendarApplication;
	urgency: DeadlineUrgency;
}

export interface CalendarTaskEntry {
	kind: 'task';
	task: ApplicationTask;
	appTitle: string;
	urgency: DeadlineUrgency;
}

export type CalendarEntry = CalendarDeadlineEntry | CalendarTaskEntry;

const URGENCY_RANK: Record<DeadlineUrgency, number> = {
	overdue: 0,
	today: 1,
	soon: 2,
	later: 3,
	none: 4
};

/**
 * Groups application deadlines and task due dates by day (YYYY-MM-DD keys).
 * Deadlines sort before tasks within a day; most urgent first.
 */
export function groupCalendarEntries(
	apps: CalendarApplication[],
	tasks: ApplicationTask[],
	todayISO: string
): Record<string, CalendarEntry[]> {
	const appTitles = new Map(apps.map((a) => [a.application_id, a.title_of_invention]));
	const byDay: Record<string, CalendarEntry[]> = {};

	for (const app of apps) {
		if (!app.deadline) continue;
		const entry: CalendarDeadlineEntry = {
			kind: 'deadline',
			app,
			urgency: getDeadlineUrgency(app.deadline, app.status, todayISO)
		};
		(byDay[app.deadline] ??= []).push(entry);
	}

	for (const task of tasks) {
		if (!task.due_date) continue;
		const entry: CalendarTaskEntry = {
			kind: 'task',
			task,
			appTitle: appTitles.get(task.application_id) ?? 'Unknown application',
			urgency: getTaskUrgency(task, todayISO)
		};
		(byDay[task.due_date] ??= []).push(entry);
	}

	for (const entries of Object.values(byDay)) {
		entries.sort((a, b) => {
			if (a.kind !== b.kind) return a.kind === 'deadline' ? -1 : 1;
			return URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
		});
	}

	return byDay;
}

/** Total open tasks + undated-task count per application id (card badges). */
export function countOpenTasks(tasks: ApplicationTask[]): number {
	return tasks.filter((t) => !t.is_completed).length;
}
