import { describe, expect, it } from 'vitest';
import {
	buildCalendarGrid,
	buildTimelineUserMap,
	daysBetween,
	getCountdownLabel,
	getDeadlineLabel,
	getDeadlineUrgency,
	getTaskUrgency,
	gridRange,
	groupCalendarEntries,
	isApplicationOverdue,
	parseMonthParam,
	shiftMonth,
	sortAssigneesForTeam,
	toLocalISODate,
	toMonthParam
} from './helpers';
import type { ApplicationTask, CalendarApplication, UserNameRecord } from './types';

const TODAY = '2026-08-06';

describe('toLocalISODate', () => {
	it('formats with zero padding', () => {
		expect(toLocalISODate(new Date(2026, 0, 5))).toBe('2026-01-05');
		expect(toLocalISODate(new Date(2026, 11, 25))).toBe('2026-12-25');
	});
});

describe('daysBetween', () => {
	it('computes whole days in both directions', () => {
		expect(daysBetween('2026-08-01', '2026-08-08')).toBe(7);
		expect(daysBetween('2026-08-08', '2026-08-01')).toBe(-7);
		expect(daysBetween(TODAY, TODAY)).toBe(0);
	});

	it('crosses month and year boundaries', () => {
		expect(daysBetween('2026-01-31', '2026-02-01')).toBe(1);
		expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
	});
});

describe('getDeadlineUrgency', () => {
	it('returns none for completed cases and missing deadlines', () => {
		expect(getDeadlineUrgency('2026-08-01', 'Completed', TODAY)).toBe('none');
		expect(getDeadlineUrgency(null, 'Filing', TODAY)).toBe('none');
	});

	it('flags overdue, today, soon (≤7d), and later', () => {
		expect(getDeadlineUrgency('2026-08-05', 'Filing', TODAY)).toBe('overdue');
		expect(getDeadlineUrgency('2026-08-06', 'Filing', TODAY)).toBe('today');
		expect(getDeadlineUrgency('2026-08-13', 'Filing', TODAY)).toBe('soon');
		expect(getDeadlineUrgency('2026-08-14', 'Filing', TODAY)).toBe('later');
	});
});

describe('isApplicationOverdue', () => {
	it('matches the overdue pill semantics', () => {
		expect(isApplicationOverdue({ deadline: '2026-08-01', status: 'Filing' }, TODAY)).toBe(true);
		expect(isApplicationOverdue({ deadline: '2026-08-01', status: 'Completed' }, TODAY)).toBe(
			false
		);
		expect(isApplicationOverdue({ deadline: '2026-09-01', status: 'Filing' }, TODAY)).toBe(false);
	});
});

describe('getDeadlineLabel', () => {
	it('renders human labels per urgency', () => {
		expect(getDeadlineLabel('overdue', '2026-08-05', TODAY)).toBe('Overdue by 1 day');
		expect(getDeadlineLabel('overdue', '2026-08-01', TODAY)).toBe('Overdue by 5 days');
		expect(getDeadlineLabel('today', TODAY, TODAY)).toBe('Due today');
		expect(getDeadlineLabel('soon', '2026-08-07', TODAY)).toBe('1 day left');
		expect(getDeadlineLabel('later', '2026-08-20', TODAY)).toBe('14 days left');
		expect(getDeadlineLabel('none', null, TODAY)).toBe('');
	});
});

describe('getCountdownLabel', () => {
	it('uses detail-page phrasing per urgency', () => {
		expect(getCountdownLabel('overdue', '2026-08-05', TODAY)).toBe('Overdue by 1 day');
		expect(getCountdownLabel('overdue', '2026-08-01', TODAY)).toBe('Overdue by 5 days');
		expect(getCountdownLabel('today', TODAY, TODAY)).toBe('Due today');
		expect(getCountdownLabel('soon', '2026-08-07', TODAY)).toBe('Due in 1 day');
		expect(getCountdownLabel('soon', '2026-08-09', TODAY)).toBe('Due in 3 days');
		expect(getCountdownLabel('later', '2026-08-20', TODAY)).toBe('Due in 14 days');
		expect(getCountdownLabel('none', null, TODAY)).toBe('');
		expect(getCountdownLabel('none', '2026-08-01', TODAY)).toBe('');
	});
});

describe('getTaskUrgency', () => {
	it('never flags completed tasks', () => {
		expect(getTaskUrgency({ due_date: '2026-08-01', is_completed: true }, TODAY)).toBe('none');
	});

	it('flags overdue / today / soon', () => {
		expect(getTaskUrgency({ due_date: '2026-08-01', is_completed: false }, TODAY)).toBe('overdue');
		expect(getTaskUrgency({ due_date: TODAY, is_completed: false }, TODAY)).toBe('today');
		expect(getTaskUrgency({ due_date: '2026-08-10', is_completed: false }, TODAY)).toBe('soon');
		expect(getTaskUrgency({ due_date: null, is_completed: false }, TODAY)).toBe('none');
	});
});

describe('buildTimelineUserMap', () => {
	const records: UserNameRecord[] = [
		{
			user_id: 'u1',
			first_name: 'Juan',
			middle_name: 'Mercado',
			last_name: 'Dela Cruz',
			role: 'Patent Team',
			is_active: true
		},
		{
			user_id: 'u2',
			first_name: null,
			middle_name: null,
			last_name: null,
			role: 'User',
			is_active: true
		}
	];

	it('builds short + full display names with an Unknown fallback', () => {
		const map = buildTimelineUserMap(records);
		expect(map.u1).toEqual({
			short: 'J. M. Dela Cruz',
			full: 'Juan Dela Cruz',
			role: 'Patent Team'
		});
		expect(map.u2.short).toBe('Unknown');
		expect(map.u2.full).toBe('Unknown');
	});
});

describe('sortAssigneesForTeam', () => {
	const records: UserNameRecord[] = [
		{
			user_id: 'a',
			first_name: 'Zoe',
			middle_name: null,
			last_name: 'A',
			role: 'TM Team',
			is_active: true
		},
		{
			user_id: 'b',
			first_name: 'Ann',
			middle_name: null,
			last_name: 'B',
			role: 'Patent Team',
			is_active: true
		},
		{
			user_id: 'c',
			first_name: 'Bob',
			middle_name: null,
			last_name: 'C',
			role: 'TM Team',
			is_active: true
		}
	];

	it('lists team members first, then everyone else alphabetically', () => {
		const sorted = sortAssigneesForTeam(records, 'TM Team');
		expect(sorted.map((r) => r.user_id)).toEqual(['c', 'a', 'b']);
	});

	it('keeps alphabetical order when no team is assigned', () => {
		const sorted = sortAssigneesForTeam(records, null);
		expect(sorted.map((r) => r.first_name)).toEqual(['Ann', 'Bob', 'Zoe']);
	});
});

describe('month params', () => {
	const NOW = new Date(2026, 7, 6); // Aug 6, 2026 - keeps fallback assertions stable

	it('parses valid months and rejects invalid ones', () => {
		expect(parseMonthParam('2026-08', NOW)).toEqual({ year: 2026, month: 8 });
		// falls back to the current month when invalid
		expect(parseMonthParam('2026-13', NOW)).toEqual({ year: 2026, month: 8 });
		expect(parseMonthParam('not-a-month', NOW)).toEqual({ year: 2026, month: 8 });
		expect(parseMonthParam(null, NOW)).toEqual({ year: 2026, month: 8 });
	});

	it('serializes and shifts across year boundaries', () => {
		expect(toMonthParam({ year: 2026, month: 8 })).toBe('2026-08');
		expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
		expect(shiftMonth({ year: 2025, month: 12 }, 1)).toEqual({ year: 2026, month: 1 });
	});
});

describe('buildCalendarGrid', () => {
	it('always returns 42 cells starting on a Sunday', () => {
		const grid = buildCalendarGrid({ year: 2026, month: 8 }, TODAY);
		expect(grid).toHaveLength(42);
		// Aug 2026 starts on a Saturday → grid starts the previous Sunday (Jul 26)
		expect(grid[0].dateISO).toBe('2026-07-26');
		expect(grid[41].dateISO).toBe('2026-09-05');
	});

	it('marks in-month and today cells', () => {
		const grid = buildCalendarGrid({ year: 2026, month: 8 }, TODAY);
		expect(grid.find((d) => d.dateISO === '2026-08-06')?.isToday).toBe(true);
		expect(grid.find((d) => d.dateISO === '2026-08-01')?.inMonth).toBe(true);
		expect(grid.find((d) => d.dateISO === '2026-07-31')?.inMonth).toBe(false);
	});

	it('exposes the query range', () => {
		const grid = buildCalendarGrid({ year: 2026, month: 2 }, TODAY);
		expect(gridRange(grid)).toEqual({ from: grid[0].dateISO, to: grid[41].dateISO });
	});
});

describe('groupCalendarEntries', () => {
	const apps: CalendarApplication[] = [
		{
			application_id: 'app-1',
			title_of_invention: 'Widget',
			status: 'Filing',
			deadline: '2026-08-10',
			team_assigned: 'Patent Team'
		}
	];
	const tasks: ApplicationTask[] = [
		{
			task_id: 'task-1',
			application_id: 'app-1',
			title: 'Draft claims',
			description: null,
			is_completed: false,
			completed_by: null,
			completed_at: null,
			created_by: 'u1',
			created_at: '2026-08-01T00:00:00Z',
			assigned_to: 'u2',
			due_date: '2026-08-10'
		},
		{
			task_id: 'task-2',
			application_id: 'app-unknown',
			title: 'Orphan task',
			description: null,
			is_completed: false,
			completed_by: null,
			completed_at: null,
			created_by: 'u1',
			created_at: '2026-08-01T00:00:00Z',
			assigned_to: null,
			due_date: null
		}
	];

	it('groups deadlines and due tasks by day, deadlines first', () => {
		const grouped = groupCalendarEntries(apps, tasks, TODAY);
		const day = grouped['2026-08-10'];
		expect(day).toHaveLength(2);
		expect(day[0].kind).toBe('deadline');
		expect(day[1].kind).toBe('task');
		expect(day[1]).toMatchObject({ appTitle: 'Widget', urgency: 'soon' });
	});

	it('skips undated tasks and deadlines', () => {
		const grouped = groupCalendarEntries(apps, tasks, TODAY);
		expect(Object.values(grouped).flat()).toHaveLength(2);
	});
});
