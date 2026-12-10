import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseReportClientOptions, parseReportQuery, searchReportClients } from './reports';

// Fixed reference: 2026-08-14 UTC
const TODAY = new Date(Date.UTC(2026, 7, 14, 12, 0, 0));

function params(init: Record<string, string>): URLSearchParams {
	return new URLSearchParams(init);
}

describe('parseReportQuery', () => {
	it('defaults to filings + this-month with no params', () => {
		const q = parseReportQuery(params({}), TODAY);
		expect(q.report).toBe('filings');
		expect(q.preset).toBe('this-month');
		expect(q.range).toEqual({ from: '2026-08-01', to: '2026-08-31' });
	});

	it('parses a valid report type and preset', () => {
		const q = parseReportQuery(params({ report: 'integrity', preset: 'ytd' }), TODAY);
		expect(q.report).toBe('integrity');
		expect(q.preset).toBe('ytd');
		expect(q.range).toEqual({ from: '2026-01-01', to: '2026-08-14' });
	});

	it('drops invalid report types and presets', () => {
		const q = parseReportQuery(params({ report: 'evil', preset: 'hacked' }), TODAY);
		expect(q.report).toBe('filings');
		expect(q.preset).toBe('this-month');
	});

	it('resolves specific-month from the month param', () => {
		const q = parseReportQuery(params({ preset: 'specific-month', month: '2026-02' }), TODAY);
		expect(q.range).toEqual({ from: '2026-02-01', to: '2026-02-28' });
		expect(q.month).toBe('2026-02');
	});

	it('falls back to this-month when specific-month has no valid month', () => {
		const q = parseReportQuery(params({ preset: 'specific-month', month: 'nope' }), TODAY);
		expect(q.month).toBeNull();
		expect(q.range).toEqual({ from: '2026-08-01', to: '2026-08-31' });
	});

	it('resolves custom ranges from from/to params', () => {
		const q = parseReportQuery(
			params({ preset: 'custom', from: '2026-07-01', to: '2026-07-15' }),
			TODAY
		);
		expect(q.range).toEqual({ from: '2026-07-01', to: '2026-07-15' });
	});

	it('rejects malformed custom bounds and falls back', () => {
		const q = parseReportQuery(
			params({ preset: 'custom', from: '07/01/2026', to: '2026-07-15' }),
			TODAY
		);
		expect(q.from).toBeNull();
		expect(q.range).toEqual({ from: '2026-08-01', to: '2026-08-31' });
	});

	it('parses a valid client uuid and accepts the client report type', () => {
		const q = parseReportQuery(
			params({ report: 'client', client: '123e4567-e89b-12d3-a456-426614174000' }),
			TODAY
		);
		expect(q.report).toBe('client');
		expect(q.client).toBe('123e4567-e89b-12d3-a456-426614174000');
	});

	it('drops invalid client ids', () => {
		const q = parseReportQuery(params({ report: 'client', client: 'not-a-uuid' }), TODAY);
		expect(q.report).toBe('client');
		expect(q.client).toBeNull();
	});

	it('defaults client to null when absent', () => {
		const q = parseReportQuery(params({ report: 'client' }), TODAY);
		expect(q.client).toBeNull();
	});
});

const ACME = {
	client_id: 'a0000000-0000-4000-8000-000000000003',
	is_individual: false,
	first_name: 'Ricardo',
	middle_name: 'Tan',
	last_name: 'Lim',
	company_name: 'Acme Ventures Corp.',
	tin: '123-456-789',
	email: 'rlim@acmeventures.ph'
};

const JUAN = {
	client_id: 'a0000000-0000-4000-8000-000000000001',
	is_individual: true,
	first_name: 'Juan',
	middle_name: 'Mercado',
	last_name: 'Dela Cruz',
	company_name: null,
	tin: null,
	email: 'juan.delacruz@example.com'
};

function createMockSupabase(response: { data: unknown[] | null; error: unknown }) {
	const chain: Record<string, ReturnType<typeof vi.fn>> = {};
	for (const method of ['select', 'or', 'order', 'limit']) {
		chain[method] = vi.fn().mockImplementation(() => chain);
	}
	chain.then = vi
		.fn()
		.mockImplementation((resolve) =>
			Promise.resolve(resolve({ data: response.data, error: response.error }))
		);

	const from = vi.fn().mockReturnValue(chain);
	const client = { schema: vi.fn().mockReturnValue({ from }) };
	return { client: client as unknown as SupabaseClient, chain, from };
}

describe('parseReportClientOptions', () => {
	it('sorts by display name and skips malformed rows', () => {
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		const options = parseReportClientOptions([JUAN, { client_id: 'not-a-uuid' }, ACME]);

		expect(options.map((option) => option.client_id)).toEqual([ACME.client_id, JUAN.client_id]);
		expect(warnSpy).toHaveBeenCalledOnce();
	});

	it('returns an empty list for empty input', () => {
		expect(parseReportClientOptions([])).toEqual([]);
	});
});

describe('searchReportClients', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('sanitizes the term and returns sorted options', async () => {
		const { client, chain } = createMockSupabase({ data: [JUAN, ACME], error: null });

		const result = await searchReportClients(client, 'acme,corp');

		expect(result).toEqual({ clients: [ACME, JUAN], error: null });
		expect(chain.or).toHaveBeenCalledWith(expect.stringContaining('%acme corp%'));
		expect(chain.limit).toHaveBeenCalledWith(20);
	});

	it('short-circuits terms below the minimum length', async () => {
		const { client, from } = createMockSupabase({ data: [ACME], error: null });

		await expect(searchReportClients(client, 'a')).resolves.toEqual({
			clients: [],
			error: null
		});
		expect(from).not.toHaveBeenCalled();
	});

	it('returns a display error when the query fails', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { client } = createMockSupabase({ data: null, error: { message: 'boom' } });

		await expect(searchReportClients(client, 'acme')).resolves.toEqual({
			clients: [],
			error: 'Could not load clients. Please try again.'
		});
		expect(errorSpy).toHaveBeenCalled();
	});
});
