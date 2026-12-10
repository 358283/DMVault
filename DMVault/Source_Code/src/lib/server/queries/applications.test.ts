import { describe, expect, it, vi } from 'vitest';
import { parseApplicationQuery, parseApplicationRows, sanitizeSearchTerm } from './applications';

describe('parseApplicationQuery', () => {
	it('returns defaults for an empty query string', () => {
		const params = parseApplicationQuery(new URLSearchParams());
		expect(params).toEqual({
			page: 1,
			search: '',
			status: 'all',
			typeId: 'all',
			missingAppNum: false,
			sorts: [{ column: 'created_at', dir: 'desc' }]
		});
	});

	it('parses a fully populated query string', () => {
		const params = parseApplicationQuery(
			new URLSearchParams(
				'page=3&search=solar&status=Filing&type=4&missingAppNum=1&sort=status:asc,created_at:desc'
			)
		);
		expect(params).toEqual({
			page: 3,
			search: 'solar',
			status: 'Filing',
			typeId: 4,
			missingAppNum: true,
			sorts: [
				{ column: 'status', dir: 'asc' },
				{ column: 'created_at', dir: 'desc' }
			]
		});
	});

	it('falls back to defaults for invalid values', () => {
		const params = parseApplicationQuery(
			new URLSearchParams('page=-2&status=Hacked&type=abc&sort=password:sideways')
		);
		expect(params.page).toBe(1);
		expect(params.status).toBe('all');
		expect(params.typeId).toBe('all');
		expect(params.sorts).toEqual([{ column: 'created_at', dir: 'desc' }]);
	});

	it('drops invalid sort entries but keeps valid ones in priority order', () => {
		const params = parseApplicationQuery(
			new URLSearchParams('sort=bogus:asc,title_of_invention:asc,status:sideways,client:desc')
		);
		expect(params.sorts).toEqual([
			{ column: 'title_of_invention', dir: 'asc' },
			{ column: 'client', dir: 'desc' }
		]);
	});

	it('keeps only the first occurrence of a duplicated sort column', () => {
		const params = parseApplicationQuery(
			new URLSearchParams('sort=status:asc,status:desc,created_at:asc')
		);
		expect(params.sorts).toEqual([
			{ column: 'status', dir: 'asc' },
			{ column: 'created_at', dir: 'asc' }
		]);
	});

	it('treats missingAppNum only for explicit truthy values', () => {
		expect(parseApplicationQuery(new URLSearchParams('missingAppNum=true')).missingAppNum).toBe(
			true
		);
		expect(parseApplicationQuery(new URLSearchParams('missingAppNum=0')).missingAppNum).toBe(false);
		expect(parseApplicationQuery(new URLSearchParams()).missingAppNum).toBe(false);
	});

	it('caps the search term at 100 characters', () => {
		const params = parseApplicationQuery(new URLSearchParams(`search=${'a'.repeat(250)}`));
		expect(params.search).toHaveLength(100);
	});
});

describe('sanitizeSearchTerm', () => {
	it('strips PostgREST filter metacharacters', () => {
		expect(sanitizeSearchTerm('a%,b_(c)."d\'e\\f')).toBe('a b c d e f');
	});

	it('collapses whitespace', () => {
		expect(sanitizeSearchTerm('  solar   charger  ')).toBe('solar charger');
	});

	it('returns an empty string when nothing safe remains', () => {
		expect(sanitizeSearchTerm('%_,().')).toBe('');
	});
});

describe('parseApplicationRows', () => {
	const validRow = {
		application_id: 'b0000000-0000-4000-8000-000000000001',
		application_number: '1-2026-000101',
		client_id: 'a0000000-0000-4000-8000-000000000001',
		title_of_invention: 'Portable Water Purification Device',
		type_of_invention_id: 1,
		pre_protection_status_id: 5,
		type_of_office_action_id: 3,
		status: 'Filing',
		filling_date: '2026-03-02',
		ipophil_link: null,
		fees: 18500,
		deadline: '2026-09-15',
		mailing_date: null,
		publication_date: null,
		inventor_names: ['Juan M. Dela Cruz'],
		contact_details: ['juan.delacruz@example.com'],
		link_to_folder: null,
		remarks: null,
		team_assigned: 'Patent Team',
		is_archived: false,
		archived_at: null,
		created_at: '2026-02-18T09:24:00+00:00',
		updated_at: '2026-02-18T09:24:00+00:00',
		type_of_invention: { id: 1, name: 'Patent' },
		pre_protection_status: { id: 5, name: 'Filed to IPOPHIL' },
		type_of_office_action: { id: 3, name: 'Formality Examination Report' },
		client_profiles: { first_name: 'Juan', last_name: 'Dela Cruz', email: 'juan@example.com' }
	};

	it('parses valid rows', () => {
		const rows = parseApplicationRows([validRow]);
		expect(rows).toHaveLength(1);
		expect(rows[0].application_number).toBe('1-2026-000101');
		expect(rows[0].client_profiles?.first_name).toBe('Juan');
	});

	it('skips malformed rows with a warning instead of throwing', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const rows = parseApplicationRows([validRow, { application_id: 'not-a-uuid' }, null, 42]);
		expect(rows).toHaveLength(1);
		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	});

	it('accepts numeric fees delivered as strings (numeric coercion)', () => {
		const rows = parseApplicationRows([{ ...validRow, fees: '18500.00' }]);
		expect(rows[0].fees).toBe(18500);
	});

	it('rejects unknown status values', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const rows = parseApplicationRows([{ ...validRow, status: 'Invented Status' }]);
		expect(rows).toHaveLength(0);
		warn.mockRestore();
	});
});
