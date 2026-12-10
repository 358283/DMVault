import { describe, expect, it } from 'vitest';
import {
	cycleUserSort,
	DEFAULT_USER_SORTS,
	parseUserSorts,
	serializeUserSorts,
	UpdateUserSchema,
	type UserSort
} from './types';

describe('serializeUserSorts', () => {
	it('returns null for the default stack and for an empty stack', () => {
		expect(serializeUserSorts(DEFAULT_USER_SORTS)).toBeNull();
		expect(serializeUserSorts([])).toBeNull();
	});

	it('serializes a single rule', () => {
		expect(serializeUserSorts([{ column: 'name', dir: 'asc' }])).toBe('name:asc');
	});

	it('serializes a multi-column stack in priority order', () => {
		expect(
			serializeUserSorts([
				{ column: 'role', dir: 'asc' },
				{ column: 'created_at', dir: 'desc' }
			])
		).toBe('role:asc,created_at:desc');
	});
});

describe('parseUserSorts', () => {
	it('returns the default for null, empty, or garbage input', () => {
		expect(parseUserSorts(null)).toEqual(DEFAULT_USER_SORTS);
		expect(parseUserSorts('')).toEqual(DEFAULT_USER_SORTS);
		expect(parseUserSorts('nope')).toEqual(DEFAULT_USER_SORTS);
	});

	it('parses legacy single-column values', () => {
		expect(parseUserSorts('email:asc')).toEqual([{ column: 'email', dir: 'asc' }]);
	});

	it('parses a stack, drops unknown columns, and dedupes', () => {
		expect(parseUserSorts('role:asc,hacked:desc,name:desc,role:desc')).toEqual([
			{ column: 'role', dir: 'asc' },
			{ column: 'name', dir: 'desc' }
		]);
	});

	it('treats a missing direction as desc', () => {
		expect(parseUserSorts('name')).toEqual([{ column: 'name', dir: 'desc' }]);
	});
});

describe('cycleUserSort', () => {
	const base: UserSort[] = [{ column: 'created_at', dir: 'desc' }];

	it('plain click replaces the stack: none → asc → desc → removed', () => {
		const asc = cycleUserSort(base, 'name', false);
		expect(asc).toEqual([{ column: 'name', dir: 'asc' }]);
		const desc = cycleUserSort(asc, 'name', false);
		expect(desc).toEqual([{ column: 'name', dir: 'desc' }]);
		// Removing the sole rule leaves an empty stack (caller falls back to default).
		expect(cycleUserSort(desc, 'name', false)).toEqual([]);
	});

	it('shift-click appends to the stack without disturbing existing rules', () => {
		const stacked = cycleUserSort(base, 'name', true);
		expect(stacked).toEqual([
			{ column: 'created_at', dir: 'desc' },
			{ column: 'name', dir: 'asc' }
		]);
	});

	it('shift-click flips the direction in place, then removes on the next pick', () => {
		const stacked: UserSort[] = [
			{ column: 'created_at', dir: 'desc' },
			{ column: 'name', dir: 'asc' }
		];
		expect(cycleUserSort(stacked, 'name', true)).toEqual([
			{ column: 'created_at', dir: 'desc' },
			{ column: 'name', dir: 'desc' }
		]);
		expect(
			cycleUserSort(
				stacked.map((s) => ({ ...s })),
				'created_at',
				true
			)
		).toEqual([{ column: 'name', dir: 'asc' }]);
	});
});

describe('UpdateUserSchema', () => {
	const base = {
		first_name: 'Jane',
		last_name: 'Doe',
		middle_name: null,
		role: 'Case Manager',
		contact_number: '+63 917 555 0101',
		address: '456 Makati',
		is_active: true
	};

	it('accepts a well-formed payload', () => {
		expect(UpdateUserSchema.safeParse(base).success).toBe(true);
	});

	it('rejects unknown keys (mass-assignment guard)', () => {
		expect(UpdateUserSchema.safeParse({ ...base, is_super_admin: true }).success).toBe(false);
	});

	it('rejects an over-long first name', () => {
		expect(UpdateUserSchema.safeParse({ ...base, first_name: 'a'.repeat(101) }).success).toBe(
			false
		);
	});

	it('rejects an invalid contact number', () => {
		expect(UpdateUserSchema.safeParse({ ...base, contact_number: 'not a phone' }).success).toBe(
			false
		);
	});

	it('trims whitespace from names', () => {
		const result = UpdateUserSchema.safeParse({ ...base, first_name: '  Jane  ' });
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.first_name).toBe('Jane');
		}
	});
});
