import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { GET } from './+server';

/** Valid UUID (version 4, variant 8) carrying a numeric suffix. */
function uuid(n: number): string {
	return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0').slice(-12)}`;
}

function logRow(n: number) {
	return {
		log_id: uuid(n),
		actor_id: null,
		details: `Event ${n}`,
		severity_level: 'notice',
		// Loopback: resolves locally as "Private network", no GeoIP network call.
		ip_address: '127.0.0.1',
		event_type: 'Logged In',
		changes: null,
		timestamp: '2026-09-17T06:05:03.000Z'
	};
}

function createMockSupabase(options: {
	permissions: string[] | null;
	permissionsError?: unknown;
	range?: (from: number, to: number) => { data: unknown[] | null; count: number; error: unknown };
	profile?: unknown;
}) {
	const insertSpy = vi.fn().mockResolvedValue({ error: null });
	const chain: Record<string, ReturnType<typeof vi.fn>> = {};
	for (const method of ['select', 'or', 'eq', 'in', 'is', 'gte', 'lt', 'order']) {
		chain[method] = vi.fn().mockImplementation(() => chain);
	}
	chain.range = vi
		.fn()
		.mockImplementation((from: number, to: number) =>
			Promise.resolve(options.range ? options.range(from, to) : { data: [], count: 0, error: null })
		);
	chain.insert = insertSpy;

	const rpc = vi.fn().mockImplementation((name: string) => {
		if (name === 'get_my_permissions') {
			return Promise.resolve({
				data: options.permissions,
				error: options.permissionsError ?? null
			});
		}
		if (name === 'get_my_profile') {
			return Promise.resolve({ data: options.profile ?? null, error: null });
		}
		return Promise.resolve({ data: null, error: null });
	});

	const schema = vi.fn().mockReturnValue({ rpc, from: vi.fn().mockReturnValue(chain) });
	return { client: { schema } as unknown as SupabaseClient, insertSpy, chain };
}

const SESSION = { user: { id: uuid(99), email: 'alice@dmvip.test' } };

function createEvent(supabase: SupabaseClient, url: string, session: unknown) {
	return {
		url: new URL(url),
		locals: { supabase, safeGetSession: async () => ({ session }) },
		getClientAddress: () => '127.0.0.1'
	};
}

describe('audit-logs export endpoint', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('rejects a request without a session (401)', async () => {
		const { client } = createMockSupabase({ permissions: ['audit_logs.view'] });
		const event = createEvent(client, 'http://localhost/audit-logs/export', null);

		await expect(GET(event as never)).rejects.toMatchObject({ status: 401 });
	});

	it('rejects a viewer without audit_logs.view (403)', async () => {
		const { client } = createMockSupabase({ permissions: ['files.view'] });
		const event = createEvent(client, 'http://localhost/audit-logs/export', SESSION);

		await expect(GET(event as never)).rejects.toMatchObject({ status: 403 });
	});

	it('rejects with 503 (not 403) when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { client } = createMockSupabase({
			permissions: null,
			permissionsError: { message: 'TypeError: fetch failed' }
		});
		const event = createEvent(client, 'http://localhost/audit-logs/export', SESSION);

		// An unreachable permission check is not an authorization decision.
		await expect(GET(event as never)).rejects.toMatchObject({ status: 503 });
		expect(errorSpy).toHaveBeenCalled();
	});

	it('returns a BOM-prefixed CSV attachment and audits the export', async () => {
		const { client, insertSpy } = createMockSupabase({
			permissions: ['audit_logs.view'],
			range: () => ({ data: [logRow(1)], count: 1, error: null }),
			profile: { first_name: 'Alice', middle_name: null, last_name: 'Smith' }
		});
		const event = createEvent(
			client,
			'http://localhost/audit-logs/export?severity=notice&q=login',
			SESSION
		);

		const res = await GET(event as never);

		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toContain('text/csv');
		expect(res.headers.get('content-disposition')).toMatch(
			/^attachment; filename="dmvault-audit-trail-\d{4}-\d{2}-\d{2}-\d{6}\.csv"$/
		);
		expect(res.headers.get('x-audit-truncated')).toBe('false');

		const bytes = new Uint8Array(await res.arrayBuffer());
		expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);

		const body = new TextDecoder().decode(bytes);
		expect(body).toContain('Audit Trail Export');
		expect(body).toContain('Filters,"search ""login"", severity notice"');
		expect(body).toContain('127.0.0.1,Private network');

		expect(insertSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				actor_id: SESSION.user.id,
				event_type: 'Exported Audit Trail',
				severity_level: 'notice',
				ip_address: '127.0.0.1'
			})
		);
	});

	it('flags a truncated export in the header and the file', async () => {
		let call = 0;
		const { client } = createMockSupabase({
			permissions: ['audit_logs.view'],
			range: () => {
				call += 1;
				return {
					data: call === 1 ? Array.from({ length: 1000 }, (_, i) => logRow(i)) : [],
					count: 5000,
					error: null
				};
			}
		});
		const event = createEvent(client, 'http://localhost/audit-logs/export', SESSION);

		const res = await GET(event as never);

		expect(res.headers.get('x-audit-truncated')).toBe('true');
		expect(await res.text()).toContain('Export truncated at 1000 of 5000 matching events.');
	});
});
