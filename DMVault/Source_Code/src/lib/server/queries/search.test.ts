import { describe, expect, it } from 'vitest';
import {
	categoriesForFilter,
	fileVaultHref,
	joinSubtitle,
	parseSearchQuery,
	sanitizeLikeTerm,
	sanitizeSearchTerm
} from './search';

describe('parseSearchQuery', () => {
	it('returns defaults when params are empty', () => {
		expect(parseSearchQuery(new URLSearchParams())).toEqual({ term: '', filter: 'all' });
	});

	it('parses and trims the term and a valid category filter', () => {
		const params = new URLSearchParams({ q: '  Aether  ', type: 'clients' });
		expect(parseSearchQuery(params)).toEqual({ term: 'Aether', filter: 'clients' });
	});

	it('falls back to "all" on an invalid filter', () => {
		const params = new URLSearchParams({ q: 'abc', type: 'payments' });
		expect(parseSearchQuery(params).filter).toBe('all');
	});

	it('caps the term at 100 characters', () => {
		const params = new URLSearchParams({ q: 'x'.repeat(150) });
		expect(parseSearchQuery(params).term).toHaveLength(100);
	});
});

describe('sanitizeSearchTerm', () => {
	it('strips PostgREST metacharacters and ILIKE wildcards', () => {
		expect(sanitizeSearchTerm("select % from 'users' where (id=1)")).toBe(
			'select from users where id=1'
		);
	});
});

describe('sanitizeLikeTerm', () => {
	it('strips wildcards but keeps dots for file names', () => {
		expect(sanitizeLikeTerm('annual_report%.pdf')).toBe('annual report .pdf');
		expect(sanitizeLikeTerm('contract v2 (final).pdf')).toBe('contract v2 (final).pdf');
	});
});

describe('categoriesForFilter', () => {
	it('expands "all" to every category in display order', () => {
		expect(categoriesForFilter('all')).toEqual([
			'applications',
			'clients',
			'users',
			'invoices',
			'files'
		]);
	});

	it('keeps a single category filter', () => {
		expect(categoriesForFilter('invoices')).toEqual(['invoices']);
	});
});

describe('joinSubtitle', () => {
	it('joins fragments with a separator and drops blanks', () => {
		expect(joinSubtitle(['INV-2026-000001', null, '  ', 'Issued'])).toBe(
			'INV-2026-000001 · Issued'
		);
	});

	it('returns null when nothing remains', () => {
		expect(joinSubtitle([null, undefined, '   '])).toBeNull();
	});
});

describe('fileVaultHref', () => {
	it('builds the pre-filtered client vault link', () => {
		expect(fileVaultHref('abc-123', 'report.pdf')).toBe('/files/abc-123?search=report.pdf');
	});

	it('encodes special characters in the file name', () => {
		expect(fileVaultHref('abc-123', 'my file (final) & signed.pdf')).toBe(
			'/files/abc-123?search=my%20file%20(final)%20%26%20signed.pdf'
		);
	});
});
