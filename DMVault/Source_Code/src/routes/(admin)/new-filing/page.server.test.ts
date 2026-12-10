import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { actions, load } from './+page.server';

const { fetchInventionTypesMock, fetchTeamRolesMock } = vi.hoisted(() => ({
	fetchInventionTypesMock: vi.fn(),
	fetchTeamRolesMock: vi.fn()
}));

vi.mock('$lib/server/queries/applications', () => ({
	fetchInventionTypes: fetchInventionTypesMock,
	fetchTeamRoles: fetchTeamRolesMock
}));
vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: vi.fn() }));
vi.mock('$lib/server/services/notifications', () => ({
	fetchUserIdsByRoles: vi.fn(),
	insertNotificationBatch: vi.fn()
}));

/** The shape supabase-js produces for a failed fetch (undici timeout). */
const TRANSPORT_ERROR = {
	message: 'TypeError: fetch failed',
	details: 'ConnectTimeoutError: Connect Timeout Error',
	hint: '',
	code: ''
};

const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';

/** A thenable that also carries `.single()`, matching supabase-js builders. */
function rpcResult(data: unknown, error: unknown = null) {
	const promise = Promise.resolve({ data, error });
	return Object.assign(promise, { single: () => promise });
}

function makeSupabase(permissions: string[] | null, error: unknown = null) {
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions') return Promise.resolve({ data: permissions, error });
		if (fn === 'get_my_profile') return rpcResult({ role: 'Encoder' });
		return rpcResult(null);
	});
	const from = vi.fn(() => ({
		select: () => ({ order: () => Promise.resolve({ data: [], error: null }) })
	}));
	return { schema: vi.fn().mockReturnValue({ rpc, from }) } as unknown as SupabaseClient;
}

function makeLocals(supabase: unknown, session: unknown = { user: { id: USER_ID } }) {
	return { supabase, safeGetSession: async () => ({ session }) };
}

function makeEvent(supabase: unknown, session: unknown = { user: { id: USER_ID } }) {
	return {
		request: { formData: async () => new FormData() },
		locals: makeLocals(supabase, session),
		getClientAddress: () => '127.0.0.1'
	};
}

// A transport failure while resolving `api.get_my_permissions()` must never be
// reported as 403 — that reads as an authorization verdict and hides the real
// cause. 503 is honest and retryable.
describe('new-filing load — permission verification (503 ≠ 403)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('redirects to /login without a session', async () => {
		await expect(
			load({ locals: makeLocals(makeSupabase(['forms.view']), null) } as never)
		).rejects.toMatchObject({ status: 303, location: '/login' });
	});

	it('403 when the check verified a denial', async () => {
		await expect(
			load({ locals: makeLocals(makeSupabase(['users.view'])) } as never)
		).rejects.toMatchObject({ status: 403 });
	});

	it('503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		await expect(
			load({ locals: makeLocals(makeSupabase(null, TRANSPORT_ERROR)) } as never)
		).rejects.toMatchObject({ status: 503 });
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
	});

	it('renders the intake form when forms.view is granted', async () => {
		fetchInventionTypesMock.mockResolvedValue([{ id: 1, name: 'Patent' }]);
		fetchTeamRolesMock.mockResolvedValue(['Encoder']);

		const result = await load({ locals: makeLocals(makeSupabase(['forms.view'])) } as never);

		expect(result.inventionTypes).toEqual([{ id: 1, name: 'Patent' }]);
		expect(result.teamRoles).toEqual(['Encoder']);
		expect(result.viewerRole).toBe('Encoder');
	});
});

describe('new-filing submit action — permission verification (503 ≠ 403)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('403 when the check verified a denial', async () => {
		const result = (await actions.submit(makeEvent(makeSupabase(['forms.view'])) as never)) as {
			status: number;
		};

		expect(result.status).toBe(403);
	});

	it('503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const result = (await actions.submit(
			makeEvent(makeSupabase(null, TRANSPORT_ERROR)) as never
		)) as { status: number; data: { message: string } };

		expect(result.status).toBe(503);
		expect(result.data.message).toContain('Could not verify your permissions');
		expect(errorSpy).toHaveBeenCalled();
	});
});
