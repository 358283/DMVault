import { AUTH_BAN_DURATION } from '$lib/server/services/auth-ban';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

const {
	insertAuditLogMock,
	fetchUserProfileDetailMock,
	isRootUserMock,
	hasFreshGovernanceStepUp,
	updateUserById
} = vi.hoisted(() => ({
	insertAuditLogMock: vi.fn(),
	fetchUserProfileDetailMock: vi.fn(),
	isRootUserMock: vi.fn(),
	hasFreshGovernanceStepUp: vi.fn(),
	updateUserById: vi.fn()
}));

vi.mock('$lib/server/supabase/admin', () => ({
	createServiceClient: () => ({ auth: { admin: { updateUserById } } })
}));
vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
vi.mock('$lib/server/queries/users', () => ({
	fetchUserProfileDetail: fetchUserProfileDetailMock,
	fetchRolesWithPermissions: vi.fn(),
	fetchUserActivity: vi.fn(),
	isRootUser: isRootUserMock
}));
vi.mock('$lib/server/services/governance', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/services/governance')>();
	return { ...actual, hasFreshGovernanceStepUp };
});

const ADMIN_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const USER_ID = 'c47ac10b-58cc-4372-a567-0e02b2c3d478';

const TARGET = {
	user_id: USER_ID,
	role: 'Case Manager',
	first_name: 'John',
	middle_name: null,
	last_name: 'Doe',
	is_active: true,
	contact_number: '+63 917 555 0101',
	address: '123 Taguig',
	created_at: '2026-01-01T00:00:00.000Z',
	email: 'john@example.com',
	has_secret: true,
	effective_permissions: []
};

function makeSupabase(
	permissions: string[],
	actorRole = 'System Admin',
	{
		profileRows = 1,
		updateError = null
	}: {
		/** Rows reported by api.update_user_profile (0 simulates a vanished target). */
		profileRows?: number;
		updateError?: { message: string } | null;
	} = {}
) {
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions') return Promise.resolve({ data: permissions });
		if (fn === 'get_my_profile') {
			return Promise.resolve({
				data: { first_name: 'Grace', middle_name: null, last_name: 'Hopper', role: actorRole }
			});
		}
		if (fn === 'update_user_profile') {
			return Promise.resolve({ data: profileRows, error: updateError });
		}
		return Promise.resolve({ data: null });
	});
	// Kept so a regression that writes through the filtered `api.user_profiles`
	// view again is caught by an explicit `not.toHaveBeenCalled()` assertion.
	const update = vi.fn(() => ({
		eq: vi.fn().mockResolvedValue({ error: null })
	}));
	const from = vi.fn(() => ({ update }));
	const schema = vi.fn(() => ({ rpc, from }));
	return { supabase: { schema }, rpc, from };
}

function makeContext(supabase: unknown, formData: FormData) {
	return {
		params: { id: USER_ID },
		request: { formData: async () => formData },
		locals: {
			supabase,
			safeGetSession: async () => ({
				session: { user: { id: ADMIN_ID, email: 'admin@example.com' } }
			})
		},
		getClientAddress: () => '127.0.0.1'
	};
}

function formData(payload: unknown): FormData {
	const fd = new FormData();
	fd.set('payload', JSON.stringify(payload));
	return fd;
}

const VALID_PAYLOAD = {
	first_name: 'Jane',
	last_name: 'Doe',
	middle_name: null,
	role: 'Case Manager',
	contact_number: '+63 917 555 0101',
	address: '456 Makati',
	is_active: true
};

beforeEach(() => {
	vi.clearAllMocks();
	fetchUserProfileDetailMock.mockResolvedValue(TARGET);
	isRootUserMock.mockResolvedValue(false);
	hasFreshGovernanceStepUp.mockReturnValue(true);
	updateUserById.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
});

describe('saveUser action — input-injection guard', () => {
	it('rejects markup in a name field and audits the attempt', async () => {
		const { supabase } = makeSupabase(['users.edit']);

		const result = (await actions.saveUser(
			makeContext(
				supabase,
				formData({ ...VALID_PAYLOAD, first_name: '<script>alert(1)</script>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				severityLevel: 'warning',
				details: expect.stringContaining('first_name')
			})
		);
	});

	it('rejects markup in the address field and audits the attempt', async () => {
		const { supabase } = makeSupabase(['users.edit']);

		const result = (await actions.saveUser(
			makeContext(
				supabase,
				formData({ ...VALID_PAYLOAD, address: '<img src=x onerror=alert(1)>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('address')
			})
		);
	});

	it('proceeds past the guard and audits the edit for clean input', async () => {
		const { supabase } = makeSupabase(['users.edit']);

		await actions.saveUser(makeContext(supabase, formData(VALID_PAYLOAD)) as never);

		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Edited Account' })
		);
		expect(insertAuditLogMock).not.toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Input Injection Attempt' })
		);
	});

	it("blocks a non-root from changing another System Admin's role (D9/I10)", async () => {
		const { supabase } = makeSupabase(['users.edit']);
		fetchUserProfileDetailMock.mockResolvedValue({ ...TARGET, role: 'System Admin' });

		const result = (await actions.saveUser(
			makeContext(supabase, formData({ ...VALID_PAYLOAD, role: 'Case Manager' })) as never
		)) as { status: number };

		expect(result.status).toBe(403);
	});

	it('lets Root demote a System Admin with a fresh step-up', async () => {
		isRootUserMock.mockResolvedValue(true);
		hasFreshGovernanceStepUp.mockReturnValue(true);
		const { supabase } = makeSupabase(['users.edit']);
		fetchUserProfileDetailMock.mockResolvedValue({ ...TARGET, role: 'System Admin' });

		const result = await actions.saveUser(
			makeContext(supabase, formData({ ...VALID_PAYLOAD, role: 'Case Manager' })) as never
		);

		expect(result).toMatchObject({ success: true });
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Root Demoted Account', severityLevel: 'warning' })
		);
	});

	it('blocks Root demoting a System Admin without a fresh step-up (RC-3/I5)', async () => {
		isRootUserMock.mockResolvedValue(true);
		hasFreshGovernanceStepUp.mockReturnValue(false);
		const { supabase } = makeSupabase(['users.edit']);
		fetchUserProfileDetailMock.mockResolvedValue({ ...TARGET, role: 'System Admin' });

		const result = (await actions.saveUser(
			makeContext(supabase, formData({ ...VALID_PAYLOAD, role: 'Case Manager' })) as never
		)) as { status: number };

		expect(result.status).toBe(403);
		expect(insertAuditLogMock).not.toHaveBeenCalled();
	});
});

describe('saveUser action — profile write path', () => {
	it('writes through the update_user_profile RPC, not the filtered view', async () => {
		const { supabase, rpc, from } = makeSupabase(['users.edit']);

		const result = await actions.saveUser(makeContext(supabase, formData(VALID_PAYLOAD)) as never);

		expect(result).toMatchObject({ success: true, changed: true });
		expect(rpc).toHaveBeenCalledWith('update_user_profile', {
			p_user_id: USER_ID,
			p_first_name: 'Jane',
			p_middle_name: null,
			p_last_name: 'Doe',
			p_role: 'Case Manager',
			p_contact_number: '+63 917 555 0101',
			p_address: '456 Makati',
			p_is_active: true
		});
		// The regression this pins: an UPDATE through `api.user_profiles` matched
		// zero rows for an archived target (the view filters is_active = true) and
		// PostgREST still reported success, so the edit was audited but never applied.
		expect(from).not.toHaveBeenCalled();
	});

	it('edits an archived account and reports the change', async () => {
		const { supabase, rpc } = makeSupabase(['users.edit']);
		fetchUserProfileDetailMock.mockResolvedValue({ ...TARGET, is_active: false });

		const result = await actions.saveUser(
			makeContext(supabase, formData({ ...VALID_PAYLOAD, is_active: false })) as never
		);

		expect(result).toMatchObject({ success: true, changed: true });
		expect(rpc).toHaveBeenCalledWith(
			'update_user_profile',
			expect.objectContaining({ p_user_id: USER_ID, p_is_active: false, p_address: '456 Makati' })
		);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Edited Account' })
		);
	});

	it('bans the GoTrue account when saveUser archives it', async () => {
		const { supabase } = makeSupabase(['users.edit']);

		const result = await actions.saveUser(
			makeContext(supabase, formData({ ...VALID_PAYLOAD, is_active: false })) as never
		);

		expect(result).toMatchObject({ success: true, changed: true });
		expect(updateUserById).toHaveBeenCalledWith(USER_ID, {
			ban_duration: AUTH_BAN_DURATION
		});
	});

	it('lifts the GoTrue ban when saveUser restores an archived account', async () => {
		fetchUserProfileDetailMock.mockResolvedValue({ ...TARGET, is_active: false });
		const { supabase } = makeSupabase(['users.edit']);

		const result = await actions.saveUser(
			makeContext(supabase, formData({ ...VALID_PAYLOAD, is_active: true })) as never
		);

		expect(result).toMatchObject({ success: true, changed: true });
		expect(updateUserById).toHaveBeenCalledWith(USER_ID, { ban_duration: 'none' });
	});

	it('reports 404 and logs nothing when the write changes no rows', async () => {
		const { supabase } = makeSupabase(['users.edit'], 'System Admin', { profileRows: 0 });

		const result = (await actions.saveUser(
			makeContext(supabase, formData(VALID_PAYLOAD)) as never
		)) as { status: number };

		expect(result.status).toBe(404);
		expect(insertAuditLogMock).not.toHaveBeenCalled();
	});

	it('reports 500 and logs nothing when the RPC fails', async () => {
		const { supabase } = makeSupabase(['users.edit'], 'System Admin', {
			updateError: { message: 'database unavailable' }
		});

		const result = (await actions.saveUser(
			makeContext(supabase, formData(VALID_PAYLOAD)) as never
		)) as { status: number };

		expect(result.status).toBe(500);
		expect(insertAuditLogMock).not.toHaveBeenCalled();
	});
});
