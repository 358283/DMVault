import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { GET } from './+server';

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

const SESSION = { user: { id: 'a47ac10b-58cc-4372-a567-0e02b2c3d499' } };

function createMockSupabase(options: {
	permissions: string[] | null;
	permissionsError?: unknown;
	rows?: unknown[] | null;
	queryError?: unknown;
}) {
	const chain: Record<string, ReturnType<typeof vi.fn>> = {};
	for (const method of ['select', 'or', 'order', 'limit']) {
		chain[method] = vi.fn().mockImplementation(() => chain);
	}
	chain.then = vi
		.fn()
		.mockImplementation((resolve) =>
			Promise.resolve(resolve({ data: options.rows ?? [], error: options.queryError ?? null }))
		);

	const rpc = vi.fn().mockResolvedValue({
		data: options.permissions,
		error: options.permissionsError ?? null
	});
	const from = vi.fn().mockReturnValue(chain);
	const schema = vi.fn().mockReturnValue({ rpc, from });

	return { client: { schema } as unknown as SupabaseClient, chain, from };
}

function createEvent(supabase: SupabaseClient | null, url: string, session: unknown) {
	return {
		url: new URL(url),
		locals: {
			supabase,
			safeGetSession: async () => ({ session })
		}
	};
}

describe('GET /api/reports/clients', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('returns 401 without a session', async () => {
		const res = await GET(
			createEvent(null, 'http://localhost/api/reports/clients?q=acme', null) as never
		);

		expect(res.status).toBe(401);
		expect(await res.json()).toEqual({ clients: [] });
		expect(res.headers.get('cache-control')).toBe('no-store');
	});

	it('returns 503 (not 403) when permissions cannot be verified', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { client } = createMockSupabase({
			permissions: null,
			permissionsError: { message: 'TypeError: fetch failed' }
		});

		const res = await GET(
			createEvent(client, 'http://localhost/api/reports/clients?q=acme', SESSION) as never
		);

		expect(res.status).toBe(503);
		expect((await res.json()).error).toContain('Could not verify your permissions');
	});

	it('returns 403 when either reports.view or clients.view is missing', async () => {
		for (const permissions of [['reports.view'], ['clients.view'], []]) {
			const { client } = createMockSupabase({ permissions });

			const res = await GET(
				createEvent(client, 'http://localhost/api/reports/clients?q=acme', SESSION) as never
			);

			expect(res.status).toBe(403);
		}
	});

	it('returns the sanitized client matches', async () => {
		const { client, chain } = createMockSupabase({
			permissions: ['reports.view', 'clients.view'],
			rows: [ACME]
		});

		const res = await GET(
			createEvent(client, 'http://localhost/api/reports/clients?q=acme%2Ccorp', SESSION) as never
		);

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ clients: [ACME] });
		expect(chain.or).toHaveBeenCalledWith(expect.stringContaining('%acme corp%'));
		expect(res.headers.get('cache-control')).toBe('no-store');
	});

	it('does not query for a term below the minimum length', async () => {
		const { client, from } = createMockSupabase({
			permissions: ['reports.view', 'clients.view']
		});

		const res = await GET(
			createEvent(client, 'http://localhost/api/reports/clients?q=a', SESSION) as never
		);

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ clients: [] });
		expect(from).not.toHaveBeenCalled();
	});

	it('returns 500 with a display error when the query fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { client } = createMockSupabase({
			permissions: ['reports.view', 'clients.view'],
			rows: null,
			queryError: { message: 'boom' }
		});

		const res = await GET(
			createEvent(client, 'http://localhost/api/reports/clients?q=acme', SESSION) as never
		);

		expect(res.status).toBe(500);
		expect(await res.json()).toEqual({
			clients: [],
			error: 'Could not load clients. Please try again.'
		});
	});
});
