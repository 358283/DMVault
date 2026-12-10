import { describe, expect, it } from 'vitest';
import { parseTaskRows, parseTimelineQuery } from './timeline';
import { serializeTimelineSorts } from '$lib/features/timeline/types';

function params(query: string): URLSearchParams {
	return new URLSearchParams(query);
}

describe('parseTimelineQuery', () => {
	it('applies defaults for an empty query', () => {
		const parsed = parseTimelineQuery(params(''));
		expect(parsed).toEqual({
			page: 1,
			search: '',
			status: 'all',
			team: 'all',
			sorts: [{ column: 'deadline', dir: 'asc' }],
			view: 'list',
			month: null
		});
	});

	it('parses the overdue pseudo-status and real statuses', () => {
		expect(parseTimelineQuery(params('status=overdue')).status).toBe('overdue');
		expect(parseTimelineQuery(params('status=Examination')).status).toBe('Examination');
		expect(parseTimelineQuery(params('status=Not+A+Status')).status).toBe('all');
	});

	it('parses team, view, and month with validation', () => {
		expect(parseTimelineQuery(params('team=Patent+Team')).team).toBe('Patent Team');
		expect(parseTimelineQuery(params('view=calendar')).view).toBe('calendar');
		expect(parseTimelineQuery(params('view=banana')).view).toBe('list');
		expect(parseTimelineQuery(params('month=2026-08')).month).toBe('2026-08');
		expect(parseTimelineQuery(params('month=2026-8')).month).toBeNull();
		expect(parseTimelineQuery(params('month=99999-01')).month).toBeNull();
	});

	it('parses sort stacks, dropping invalid entries and duplicates', () => {
		expect(parseTimelineQuery(params('sort=deadline:asc,created_at:desc')).sorts).toEqual([
			{ column: 'deadline', dir: 'asc' },
			{ column: 'created_at', dir: 'desc' }
		]);
		expect(parseTimelineQuery(params('sort=deadline:asc,deadline:desc,bogus:asc')).sorts).toEqual([
			{ column: 'deadline', dir: 'asc' }
		]);
		// nothing valid → timeline default (nearest deadline first)
		expect(parseTimelineQuery(params('sort=bogus:asc')).sorts).toEqual([
			{ column: 'deadline', dir: 'asc' }
		]);
	});

	it('clamps invalid pages and over-long search terms', () => {
		expect(parseTimelineQuery(params('page=-3')).page).toBe(1);
		expect(parseTimelineQuery(params('page=abc')).page).toBe(1);
		expect(parseTimelineQuery(params('page=3')).page).toBe(3);
		expect(parseTimelineQuery(params(`search=${'x'.repeat(200)}`)).search).toHaveLength(100);
	});
});

describe('serializeTimelineSorts', () => {
	it('returns null for the default stack (keeps the URL clean)', () => {
		expect(serializeTimelineSorts([{ column: 'deadline', dir: 'asc' }])).toBeNull();
		expect(serializeTimelineSorts([])).toBeNull();
	});

	it('serializes non-default stacks in URL format', () => {
		expect(
			serializeTimelineSorts([
				{ column: 'created_at', dir: 'desc' },
				{ column: 'client', dir: 'asc' }
			])
		).toBe('created_at:desc,client:asc');
	});
});

describe('parseTaskRows', () => {
	const validRow = {
		task_id: '11111111-1111-4111-8111-111111111111',
		application_id: '22222222-2222-4222-8222-222222222222',
		title: 'Draft response',
		description: null,
		is_completed: false,
		completed_by: null,
		completed_at: null,
		created_by: '33333333-3333-4333-8333-333333333333',
		created_at: '2026-08-01T00:00:00Z',
		assigned_to: null,
		due_date: '2026-08-09'
	};

	it('parses valid rows and skips malformed ones', () => {
		const rows = [validRow, { ...validRow, task_id: 'not-a-uuid' }, { garbage: true }];
		const parsed = parseTaskRows(rows);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].title).toBe('Draft response');
		expect(parsed[0].due_date).toBe('2026-08-09');
	});
});
