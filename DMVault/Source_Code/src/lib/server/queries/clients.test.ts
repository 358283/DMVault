import { describe, expect, it } from 'vitest';
import { parseClientQuery, parseClientRows, sanitizeSearchTerm } from './clients';

describe('parseClientQuery', () => {
	it('returns default parameters when searchParams are empty', () => {
		const result = parseClientQuery(new URLSearchParams());
		expect(result).toEqual({
			page: 1,
			search: '',
			type: 'all',
			sorts: [{ column: 'created_at', dir: 'desc' }]
		});
	});

	it('parses valid page, search, type, and sort params', () => {
		const searchParams = new URLSearchParams({
			page: '2',
			search: '  Aether  ',
			type: 'company',
			sort: 'name:asc,created_at:desc'
		});
		const result = parseClientQuery(searchParams);
		expect(result).toEqual({
			page: 2,
			search: 'Aether',
			type: 'company',
			sorts: [
				{ column: 'name', dir: 'asc' },
				{ column: 'created_at', dir: 'desc' }
			]
		});
	});

	it('falls back gracefully on invalid values', () => {
		const searchParams = new URLSearchParams({
			page: '-5',
			type: 'invalid',
			sort: 'invalid_col:asc'
		});
		const result = parseClientQuery(searchParams);
		expect(result).toEqual({
			page: 1,
			search: '',
			type: 'all',
			sorts: [{ column: 'created_at', dir: 'desc' }]
		});
	});
});

describe('sanitizeSearchTerm', () => {
	it('strips special characters and normalizes whitespace', () => {
		expect(sanitizeSearchTerm("select % from 'users' where (id=1)")).toBe(
			'select from users where id=1'
		);
	});
});

describe('parseClientRows', () => {
	it('parses valid client profiles and skips invalid rows', () => {
		const validRow = {
			client_id: '123e4567-e89b-12d3-a456-426614174000',
			is_individual: true,
			first_name: 'John',
			last_name: 'Doe',
			middle_name: null,
			email: 'john@example.com',
			mobile_number: '+123456789',
			nationality: 'Filipino',
			company_name: null,
			company_address: null,
			tin: null,
			business_style: null,
			registered_address: null,
			is_archived: false,
			archived_at: null,
			created_at: '2026-01-01T00:00:00Z',
			updated_at: '2026-01-01T00:00:00Z'
		};
		const invalidRow = { client_id: 'not-a-uuid' };

		const result = parseClientRows([validRow, invalidRow]);
		expect(result).toHaveLength(1);
		expect(result[0].first_name).toBe('John');
	});
});
