import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { actions, load } from './+page.server';

const LOG_ID = '123e4567-e89b-12d3-a456-426614174000';
const ACTOR_ID = '987e6543-e21b-12d3-a456-426614174000';
const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';

function createMockSupabase(
	permissions: string[] | null,
	queryData: unknown[] = [],
	queryCount = 0,
	permissionError: unknown = null,
	blockedIps: string[] = []
) {
	const chain = {
		select: vi.fn().mockReturnThis(),
		or: vi.fn().mockReturnThis(),
		eq: vi.fn().mockReturnThis(),
		in: vi.fn().mockReturnThis(),
		is: vi.fn().mockReturnThis(),
		gte: vi.fn().mockReturnThis(),
		lt: vi.fn().mockReturnThis(),
		order: vi.fn().mockReturnThis(),
		range: vi.fn().mockResolvedValue({
			data: queryData,
			count: queryCount,
			error: null
		})
	};

	const blockedIpChain = {
		select: vi.fn().mockResolvedValue({
			data: blockedIps.map((ip_address) => ({ ip_address })),
			error: null
		})
	};

	return {
		schema: vi.fn().mockReturnValue({
			rpc: vi.fn().mockImplementation((rpcName: string) => {
				if (rpcName === 'get_my_permissions') {
					return Promise.resolve({ data: permissions, error: permissionError });
				}
				if (rpcName === 'list_audit_event_types') {
					return Promise.resolve({
						data: [{ event_type: 'settings.update', event_count: 3 }],
						error: null
					});
				}
				if (rpcName === 'list_audit_actors') {
					return Promise.resolve({
						data: [{ actor_id: ACTOR_ID, full_name: 'A. B. Smith' }],
						error: null
					});
				}
				return Promise.resolve({ data: null, error: null });
			}),
			from: vi.fn().mockImplementation((table: string) => {
				return table === 'blocked_ips' ? blockedIpChain : chain;
			})
		})
	} as unknown as SupabaseClient;
}

function createActionSupabase(
	permissions: string[] | null,
	blockIpResult: { data: unknown; error: unknown } = { data: null, error: null },
	permissionError: unknown = null
) {
	const insert = vi.fn().mockResolvedValue({ error: null });
	const from = vi.fn().mockReturnValue({ insert });
	const rpc = vi.fn().mockImplementation((rpcName: string) => {
		if (rpcName === 'get_my_permissions') {
			return Promise.resolve({ data: permissions, error: permissionError });
		}
		if (rpcName === 'block_ip') {
			return Promise.resolve(blockIpResult);
		}
		return Promise.resolve({ data: null, error: null });
	});
	const schema = vi.fn().mockReturnValue({ rpc, from });

	return { supabase: { schema } as unknown as SupabaseClient, rpc, from, insert };
}

function makeActionEvent(
	supabase: SupabaseClient,
	options: {
		fields?: Record<string, string>;
		address?: string;
		addressFails?: boolean;
		session?: unknown;
	} = {}
) {
	const body = new URLSearchParams({
		log_id: LOG_ID,
		reason: '',
		expires_in: '7d',
		...options.fields
	});
	const request = new Request('http://localhost/audit-logs?/blockIp', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body
	});
	const safeGetSession = vi.fn().mockResolvedValue({
		session:
			options.session === undefined
				? { user: { id: USER_ID } }
				: (options.session as { user: { id: string } } | null)
	});
	const getClientAddress = vi.fn(() => {
		if (options.addressFails) throw new Error('no address');
		return options.address ?? '::1';
	});

	return {
		request,
		locals: { supabase, safeGetSession },
		getClientAddress
	} as unknown as Parameters<typeof actions.blockIp>[0];
}

describe('audit-logs page.server load', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('throws 403 when user lacks audit_logs.view permission', async () => {
		const mockSupabase = createMockSupabase(['files.view']);
		const event = {
			url: new URL('http://localhost/audit-logs'),
			depends: vi.fn(),
			locals: { supabase: mockSupabase }
		};

		await expect(load(event as unknown as Parameters<typeof load>[0])).rejects.toMatchObject({
			status: 403,
			body: { message: 'Unauthorized access to audit logs' }
		});
	});

	it('throws 503 (not 403) when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		// The shape supabase-js produces for a failed fetch (undici timeout).
		const transportError = {
			message: 'TypeError: fetch failed',
			details: 'ConnectTimeoutError: Connect Timeout Error',
			hint: '',
			code: ''
		};

		const mockSupabase = createMockSupabase(null, [], 0, transportError);
		const event = {
			url: new URL('http://localhost/audit-logs'),
			depends: vi.fn(),
			locals: { supabase: mockSupabase }
		};

		// A transport failure must not masquerade as an authorization decision.
		await expect(load(event as unknown as Parameters<typeof load>[0])).rejects.toMatchObject({
			status: 503
		});
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
	});

	it('loads audit logs when user has audit_logs.view permission', async () => {
		const mockLog = {
			log_id: LOG_ID,
			actor_id: ACTOR_ID,
			details: 'Updated settings',
			severity_level: 'notice',
			ip_address: '127.0.0.1',
			event_type: 'settings.update',
			changes: null,
			timestamp: '2026-07-31T08:00:00Z',
			user_profiles: { first_name: 'Alice', last_name: 'Smith', role: 'admin' }
		};

		const mockSupabase = createMockSupabase(['audit_logs.view'], [mockLog], 1);
		const dependsFn = vi.fn();
		const event = {
			url: new URL(
				'http://localhost/audit-logs?q=settings&severity=notice&event_type=settings.update' +
					`&actor=${ACTOR_ID}&page=1&page_size=10`
			),
			depends: dependsFn,
			locals: { supabase: mockSupabase }
		};

		const res = await load(event as unknown as Parameters<typeof load>[0]);

		expect(dependsFn).toHaveBeenCalledWith('db:audit-logs');
		expect(res.totalCount).toBe(1);
		expect(res.logs).toHaveLength(1);
		expect(res.logs[0].log_id).toBe(LOG_ID);
		// Loopback IP resolves locally as a private network, no GeoIP call needed.
		expect(res.logs[0].ip_location).toBe('Private network');
		expect(res.permissions).toEqual(['audit_logs.view']);
		expect(res.canBlockIp).toBe(false);
		expect(res.canViewUsers).toBe(false);
		expect(res.blockedIps).toEqual([]);
		expect(res.filters.search).toBe('settings');
		expect(res.filters.severities).toEqual(['notice']);
		expect(res.filters.eventTypes).toEqual(['settings.update']);
		expect(res.filters.actors).toEqual([ACTOR_ID]);
		expect(res.eventTypeOptions).toEqual([{ event_type: 'settings.update', event_count: 3 }]);
		expect(res.actorOptions).toEqual([{ actor_id: ACTOR_ID, full_name: 'A. B. Smith' }]);
	});

	it('loads active blocked IPs for a user with security.ip_block', async () => {
		const mockSupabase = createMockSupabase(
			['audit_logs.view', 'security.ip_block', 'users.view'],
			[],
			0,
			null,
			['203.0.113.9']
		);
		const event = {
			url: new URL('http://localhost/audit-logs'),
			depends: vi.fn(),
			locals: { supabase: mockSupabase }
		};

		const res = await load(event as unknown as Parameters<typeof load>[0]);

		expect(res.canBlockIp).toBe(true);
		expect(res.canViewUsers).toBe(true);
		expect(res.blockedIps).toEqual(['203.0.113.9']);
	});

	it('enriches public IPs with a GeoIP location label', async () => {
		const mockLog = {
			log_id: LOG_ID,
			actor_id: ACTOR_ID,
			details: 'Logged In',
			severity_level: 'notice',
			ip_address: '8.8.8.8',
			event_type: 'Logged In',
			changes: null,
			timestamp: '2026-07-31T08:00:00Z',
			user_profiles: null
		};

		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue({
				ok: true,
				json: async () => ({
					success: true,
					city: 'Mountain View',
					region: 'California',
					country: 'United States'
				})
			})
		);

		const mockSupabase = createMockSupabase(['audit_logs.view'], [mockLog], 1);
		const event = {
			url: new URL('http://localhost/audit-logs'),
			depends: vi.fn(),
			locals: { supabase: mockSupabase }
		};

		const res = await load(event as unknown as Parameters<typeof load>[0]);
		expect(res.logs[0].ip_location).toBe('Mountain View, United States');
	});
});

describe('audit-logs blockIp action', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('blocks the IP resolved from the audit entry', async () => {
		const { supabase, rpc } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'blocked', ip_address: '203.0.113.9' },
			error: null
		});

		const result = await actions.blockIp(makeActionEvent(supabase));

		expect(result).toEqual({ success: true, message: 'IP address blocked.' });
		expect(rpc).toHaveBeenCalledWith('block_ip', {
			p_log_id: LOG_ID,
			p_actor_ip: '127.0.0.1',
			p_reason: null,
			p_expires_at: expect.any(String)
		});
	});

	it('sends a permanent block with a null expiry', async () => {
		const { supabase, rpc } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'blocked' },
			error: null
		});

		await actions.blockIp(makeActionEvent(supabase, { fields: { expires_in: 'permanent' } }));

		expect(rpc).toHaveBeenCalledWith('block_ip', expect.objectContaining({ p_expires_at: null }));
	});

	it('rejects blocking the caller own IP', async () => {
		const { supabase } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'self_ip' },
			error: null
		});

		const result = await actions.blockIp(makeActionEvent(supabase));

		expect(result).toMatchObject({
			status: 400,
			data: { message: 'You cannot block your own IP address.' }
		});
	});

	it('reports an already-blocked IP', async () => {
		const { supabase } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'already_blocked' },
			error: null
		});

		const result = await actions.blockIp(makeActionEvent(supabase));

		expect(result).toMatchObject({
			status: 409,
			data: { message: 'This IP address is already blocked.' }
		});
	});

	it('reports an audit entry with no IP', async () => {
		const { supabase } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'no_ip' },
			error: null
		});

		const result = await actions.blockIp(makeActionEvent(supabase));

		expect(result).toMatchObject({
			status: 400,
			data: { message: 'This audit entry has no IP address to block.' }
		});
	});

	it('reports a missing audit entry', async () => {
		const { supabase } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'not_found' },
			error: null
		});

		const result = await actions.blockIp(makeActionEvent(supabase));

		expect(result).toMatchObject({ status: 404, data: { message: 'Audit entry not found.' } });
	});

	it('denies callers without security.ip_block', async () => {
		const { supabase, rpc } = createActionSupabase(['audit_logs.view']);

		const result = await actions.blockIp(makeActionEvent(supabase));

		expect(result).toMatchObject({ status: 403 });
		expect(rpc).not.toHaveBeenCalledWith('block_ip', expect.anything());
	});

	it('returns 503 when the permission check is unavailable', async () => {
		const { supabase } = createActionSupabase(null, undefined, {
			message: 'TypeError: fetch failed'
		});

		const result = await actions.blockIp(makeActionEvent(supabase));

		expect(result).toMatchObject({ status: 503 });
	});

	it('returns 401 without a session', async () => {
		const { supabase } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'blocked' },
			error: null
		});

		const result = await actions.blockIp(makeActionEvent(supabase, { session: null }));

		expect(result).toMatchObject({ status: 401 });
	});

	it('rejects markup in the reason and audits the attempt', async () => {
		const { supabase, rpc, insert } = createActionSupabase(
			['audit_logs.view', 'security.ip_block'],
			{ data: { status: 'blocked' }, error: null }
		);

		const result = await actions.blockIp(
			makeActionEvent(supabase, { fields: { reason: '<script>alert(1)</script>' } })
		);

		expect(result).toMatchObject({ status: 400 });
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ event_type: 'Input Injection Attempt' })
		);
		expect(rpc).not.toHaveBeenCalledWith('block_ip', expect.anything());
	});

	it('rejects an unverifiable client address', async () => {
		const { supabase, rpc } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'blocked' },
			error: null
		});

		const result = await actions.blockIp(makeActionEvent(supabase, { addressFails: true }));

		expect(result).toMatchObject({ status: 400 });
		expect(rpc).not.toHaveBeenCalledWith('block_ip', expect.anything());
	});

	it('rejects an invalid form payload before the RPC', async () => {
		const { supabase, rpc } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: { status: 'blocked' },
			error: null
		});

		const result = await actions.blockIp(
			makeActionEvent(supabase, { fields: { log_id: 'not-a-uuid' } })
		);

		expect(result).toMatchObject({ status: 400 });
		expect(rpc).not.toHaveBeenCalledWith('block_ip', expect.anything());
	});

	it('returns 500 when the RPC fails', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { supabase } = createActionSupabase(['audit_logs.view', 'security.ip_block'], {
			data: null,
			error: { message: 'boom' }
		});

		const result = await actions.blockIp(makeActionEvent(supabase));

		expect(result).toMatchObject({ status: 500 });
		expect(errorSpy).toHaveBeenCalled();
	});
});
