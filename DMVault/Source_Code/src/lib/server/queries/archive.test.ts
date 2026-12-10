import { describe, expect, it } from 'vitest';
import { ARCHIVE_PAGE_SIZE } from '$lib/features/archive/types';
import { parseArchiveQuery } from './archive';

describe('parseArchiveQuery', () => {
	it('returns defaults for an empty query string', () => {
		expect(parseArchiveQuery(new URLSearchParams())).toEqual({
			page: 1,
			pageSize: ARCHIVE_PAGE_SIZE,
			search: '',
			category: 'all',
			sorts: [{ column: 'days_remaining', direction: 'asc' }]
		});
	});

	it('parses page, search, category, and sort params', () => {
		const parsed = parseArchiveQuery(
			new URLSearchParams({
				page: '3',
				q: 'acme',
				category: 'file',
				sort: 'name:desc'
			})
		);

		expect(parsed.page).toBe(3);
		expect(parsed.search).toBe('acme');
		expect(parsed.category).toBe('file');
		expect(parsed.sorts).toEqual([{ column: 'name', direction: 'desc' }]);
	});

	it('maps legacy ?type= deep links onto categories', () => {
		expect(parseArchiveQuery(new URLSearchParams({ type: 'files' })).category).toBe('file');
		expect(parseArchiveQuery(new URLSearchParams({ type: 'expiring' })).category).toBe('expiring');
	});

	it('prefers the canonical category over the legacy type', () => {
		const parsed = parseArchiveQuery(new URLSearchParams({ category: 'client', type: 'files' }));
		expect(parsed.category).toBe('client');
	});

	it('falls back on invalid page, category, and sort values', () => {
		const parsed = parseArchiveQuery(
			new URLSearchParams({ page: '0', category: 'nope', sort: 'bogus:up' })
		);

		expect(parsed.page).toBe(1);
		expect(parsed.category).toBe('all');
		expect(parsed.sorts).toEqual([{ column: 'days_remaining', direction: 'asc' }]);
	});
});
