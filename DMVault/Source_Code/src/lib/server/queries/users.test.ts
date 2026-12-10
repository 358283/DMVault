import { describe, expect, it } from 'vitest';
import {
	applyUserQuery,
	parseUserQuery,
	parseUserRows,
	PAGE_SIZE,
	type UserQueryParams
} from './users';
import type { AdminUser } from '$lib/features/users/types';

function makeUser(overrides: Partial<AdminUser> = {}): AdminUser {
	return {
		user_id: 'b47ac10b-58cc-4372-a567-0e02b2c3d479',
		role: 'Patent Team',
		first_name: 'Ada',
		middle_name: null,
		last_name: 'Lovelace',
		is_active: true,
		contact_number: null,
		address: null,
		created_at: '2026-01-01T00:00:00Z',
		email: 'ada@dmv.ph',
		has_secret: true,
		...overrides
	};
}

const baseParams: UserQueryParams = {
	page: 1,
	search: '',
	role: 'all',
	status: 'all',
	sorts: [{ column: 'created_at', dir: 'desc' }]
};

describe('parseUserQuery', () => {
	it('returns defaults for an empty query string', () => {
		expect(parseUserQuery(new URLSearchParams())).toEqual({
			page: 1,
			search: '',
			role: 'all',
			status: 'all',
			sorts: [{ column: 'created_at', dir: 'desc' }]
		});
	});

	it('parses a fully populated query string', () => {
		const params = parseUserQuery(
			new URLSearchParams('page=2&search=ada&role=Patent+Team&status=invited&sort=name:asc')
		);
		expect(params).toEqual({
			page: 2,
			search: 'ada',
			role: 'Patent Team',
			status: 'invited',
			sorts: [{ column: 'name', dir: 'asc' }]
		});
	});

	it('parses a multi-column sort stack in priority order', () => {
		const params = parseUserQuery(new URLSearchParams('sort=role:asc,name:desc'));
		expect(params.sorts).toEqual([
			{ column: 'role', dir: 'asc' },
			{ column: 'name', dir: 'desc' }
		]);
	});

	it('falls back to defaults for invalid values', () => {
		const params = parseUserQuery(
			new URLSearchParams('page=-1&status=hacked&sort=password:sideways')
		);
		expect(params.page).toBe(1);
		expect(params.status).toBe('all');
		expect(params.sorts).toEqual([{ column: 'created_at', dir: 'desc' }]);
	});

	it('caps the search term at 100 characters', () => {
		const params = parseUserQuery(new URLSearchParams(`search=${'a'.repeat(250)}`));
		expect(params.search).toHaveLength(100);
	});
});

describe('parseUserRows', () => {
	it('keeps valid rows and skips malformed ones', () => {
		const rows = [makeUser(), { user_id: 'not-a-uuid' }, makeUser({ email: null })];
		const users = parseUserRows(rows);
		expect(users).toHaveLength(2);
		expect(users[1].email).toBeNull();
	});
});

describe('applyUserQuery', () => {
	const users: AdminUser[] = [
		makeUser({ first_name: 'Ada', last_name: 'Lovelace', created_at: '2026-01-03T00:00:00Z' }),
		makeUser({
			first_name: 'Grace',
			last_name: 'Hopper',
			email: 'grace@dmv.ph',
			role: 'TM Team',
			has_secret: false,
			created_at: '2026-01-02T00:00:00Z'
		}),
		makeUser({
			first_name: 'Alan',
			last_name: 'Turing',
			email: 'alan@dmv.ph',
			role: 'System Admin',
			is_active: false,
			created_at: '2026-01-01T00:00:00Z'
		})
	];

	it('returns only active and invited users when no filters are applied', () => {
		const page = applyUserQuery(users, baseParams);
		expect(page.totalCount).toBe(2);
		expect(page.users.map((u) => u.first_name)).toEqual(['Ada', 'Grace']);
	});

	it('surfaces archived accounts only via the explicit archived filter', () => {
		expect(applyUserQuery(users, { ...baseParams, status: 'archived' }).totalCount).toBe(1);
		expect(applyUserQuery(users, { ...baseParams, status: 'archived' }).users[0].first_name).toBe(
			'Alan'
		);
	});

	it('matches search against name and email, case-insensitively', () => {
		expect(applyUserQuery(users, { ...baseParams, search: 'GRACE' }).totalCount).toBe(1);
		// Alan is archived, so the email search needs the archived filter.
		expect(
			applyUserQuery(users, { ...baseParams, search: 'alan@dmv', status: 'archived' }).totalCount
		).toBe(1);
		expect(applyUserQuery(users, { ...baseParams, search: 'nobody' }).totalCount).toBe(0);
	});

	it('filters by exact role', () => {
		const page = applyUserQuery(users, { ...baseParams, role: 'TM Team' });
		expect(page.totalCount).toBe(1);
		expect(page.users[0].first_name).toBe('Grace');
	});

	it('filters by derived status', () => {
		expect(applyUserQuery(users, { ...baseParams, status: 'active' }).totalCount).toBe(1);
		expect(applyUserQuery(users, { ...baseParams, status: 'invited' }).totalCount).toBe(1);
	});

	it('sorts by name ascending and descending', () => {
		const asc = applyUserQuery(users, { ...baseParams, sorts: [{ column: 'name', dir: 'asc' }] });
		expect(asc.users.map((u) => u.first_name)).toEqual(['Ada', 'Grace']);
		const desc = applyUserQuery(users, { ...baseParams, sorts: [{ column: 'name', dir: 'desc' }] });
		expect(desc.users.map((u) => u.first_name)).toEqual(['Grace', 'Ada']);
	});

	it('sorts by status with active first when ascending', () => {
		const page = applyUserQuery(users, {
			...baseParams,
			sorts: [{ column: 'status', dir: 'asc' }]
		});
		expect(page.users.map((u) => u.first_name)).toEqual(['Ada', 'Grace']);
	});

	it('applies the second sort rule to break ties', () => {
		const tied = [
			makeUser({ first_name: 'Zoe', role: 'Encoder', created_at: '2026-01-01T00:00:00Z' }),
			makeUser({ first_name: 'Bob', role: 'Encoder', created_at: '2026-01-02T00:00:00Z' }),
			makeUser({ first_name: 'Amy', role: 'Encoder', created_at: '2026-01-03T00:00:00Z' })
		];
		const page = applyUserQuery(tied, {
			...baseParams,
			sorts: [
				{ column: 'role', dir: 'asc' },
				{ column: 'name', dir: 'asc' }
			]
		});
		expect(page.users.map((u) => u.first_name)).toEqual(['Amy', 'Bob', 'Zoe']);
	});

	it('slices pages and clamps out-of-range page numbers', () => {
		const many = Array.from({ length: PAGE_SIZE + 2 }, (_, i) =>
			makeUser({ user_id: `b47ac10b-58cc-4372-a567-0e02b2c3d4${String(i).padStart(2, '0')}` })
		);
		const pageOne = applyUserQuery(many, { ...baseParams, page: 1 });
		expect(pageOne.users).toHaveLength(PAGE_SIZE);
		expect(pageOne.pageCount).toBe(2);
		const pageTwo = applyUserQuery(many, { ...baseParams, page: 2 });
		expect(pageTwo.users).toHaveLength(2);
		// Asking for page 99 clamps to the last page instead of returning empty
		const clamped = applyUserQuery(many, { ...baseParams, page: 99 });
		expect(clamped.users).toHaveLength(2);
	});
});
