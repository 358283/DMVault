import { AUTH_BAN_DURATION } from '$lib/server/services/auth-ban';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

const {
	generateLink,
	sendPasswordResetEmail,
	sendInviteEmail,
	deleteUser,
	updateUserById,
	hasFreshGovernanceStepUp
} = vi.hoisted(() => ({
	generateLink: vi.fn(),
	sendPasswordResetEmail: vi.fn(),
	sendInviteEmail: vi.fn(),
	deleteUser: vi.fn(),
	updateUserById: vi.fn(),
	hasFreshGovernanceStepUp: vi.fn()
}));

vi.mock('$lib/server/supabase/admin', () => ({
	createServiceClient: () => ({
		auth: { admin: { generateLink, deleteUser, updateUserById } }
	})
}));

vi.mock('$lib/server/services/email', () => ({ sendPasswordResetEmail, sendInviteEmail }));

vi.mock('$lib/server/services/governance', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/services/governance')>();
	return { ...actual, hasFreshGovernanceStepUp };
});

const ADMIN_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const TARGET_ID = 'b47ac10b-58cc-4372-a567-0e02b2c3d401';

const makeTarget = (overrides: Record<string, unknown> = {}) => ({
	user_id: TARGET_ID,
	role: 'Encoder',
	first_name: 'Ada',
	middle_name: null,
	last_name: 'Lovelace',
	is_active: true,
	contact_number: null,
	address: null,
	created_at: '2026-01-01T00:00:00.000Z',
	email: 'ada@example.com',
	has_secret: true,
	effective_permissions: [],
	...overrides
});

const ROLE_CATALOG = [
	{ name: 'System Admin', description: null, is_system: true, permissions: [] },
	{ name: 'User Admin', description: null, is_system: true, permissions: [] },
	{ name: 'Encoder', description: null, is_system: false, permissions: [] }
];

interface MockOptions {
	permissions?: string[];
	actorRole?: string;
	target?: ReturnType<typeof makeTarget> | null;
	updateError?: { message: string } | null;
	/** Rows reported by api.set_user_status (0 simulates a vanished target). */
	statusRows?: number;
	isRoot?: boolean;
}

const makeSupabase = ({
	permissions = [],
	actorRole = 'System Admin',
	target = makeTarget(),
	updateError = null,
	statusRows = 1,
	isRoot = false
}: MockOptions = {}) => {
	const updateEq = vi.fn().mockResolvedValue({ error: updateError });
	const update = vi.fn(() => ({ eq: updateEq }));
	const insert = vi.fn().mockResolvedValue({ error: null });
	const from = vi.fn((table: string) => (table === 'user_profiles' ? { update } : { insert }));
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions') return Promise.resolve({ data: permissions });
		if (fn === 'get_my_profile') {
			return Promise.resolve({
				data: {
					first_name: 'Grace',
					middle_name: null,
					last_name: 'Hopper',
					role: actorRole
				}
			});
		}
		if (fn === 'get_user_profile_detail') return Promise.resolve({ data: target });
		if (fn === 'list_roles_with_permissions') return Promise.resolve({ data: ROLE_CATALOG });
		if (fn === 'set_user_status') return Promise.resolve({ data: statusRows, error: updateError });
		if (fn === 'is_root') return Promise.resolve({ data: isRoot });
		return Promise.resolve({ data: null });
	});
	const schema = vi.fn(() => ({ rpc, from }));
	return { supabase: { schema }, rpc, update, updateEq, insert };
};

const makeRequest = (data: Record<string, string>) =>
	new Request('http://localhost/users', {
		method: 'POST',
		body: new URLSearchParams(data)
	});

const makeActionContext = (
	request: Request,
	supabase: unknown,
	{ session = true, userId = ADMIN_ID }: { session?: boolean; userId?: string } = {}
) => ({
	request,
	url: new URL('http://localhost/users'),
	locals: {
		supabase,
		safeGetSession: async () => ({
			session: session ? { user: { id: userId, email: 'admin@example.com' } } : null
		})
	},
	getClientAddress: () => '127.0.0.1'
});

beforeEach(() => {
	vi.clearAllMocks();
	hasFreshGovernanceStepUp.mockReturnValue(true);
	updateUserById.mockResolvedValue({ data: { user: { id: TARGET_ID } }, error: null });
});

describe('setUserStatus action', () => {
	it('rejects unauthenticated callers', async () => {
		const { supabase } = makeSupabase({ permissions: ['users.archive'] });
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'archived' }), supabase, {
				session: false
			}) as never
		);
		expect(result).toMatchObject({ status: 401 });
	});

	it('rejects callers without users.archive', async () => {
		const { supabase, rpc } = makeSupabase({ permissions: [] });
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'archived' }), supabase) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(rpc).not.toHaveBeenCalledWith('set_user_status', expect.anything());
	});

	it('blocks archiving your own account', async () => {
		const { supabase, rpc } = makeSupabase({ permissions: ['users.archive'] });
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: ADMIN_ID, status: 'archived' }), supabase) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(rpc).not.toHaveBeenCalledWith('set_user_status', expect.anything());
	});

	it('archives the account and writes an audit entry', async () => {
		const { supabase, rpc, insert } = makeSupabase({
			permissions: ['users.archive']
		});
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'archived' }), supabase) as never
		);

		expect(result).toMatchObject({ success: true, changed: true });
		expect(rpc).toHaveBeenCalledWith('set_user_status', {
			p_user_id: TARGET_ID,
			p_is_active: false
		});
		expect(updateUserById).toHaveBeenCalledWith(TARGET_ID, {
			ban_duration: AUTH_BAN_DURATION
		});
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				event_type: 'Archived Account',
				severity_level: 'warning',
				changes: { 'Account Status': { old: 'Active', new: 'Archived' } }
			})
		);
	});

	it('restores an archived account through the RPC (not the is_active-filtered view)', async () => {
		const { supabase, rpc, insert } = makeSupabase({
			permissions: ['users.archive'],
			target: makeTarget({ is_active: false })
		});
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'active' }), supabase) as never
		);

		expect(result).toMatchObject({ success: true, changed: true });
		expect(rpc).toHaveBeenCalledWith('set_user_status', {
			p_user_id: TARGET_ID,
			p_is_active: true
		});
		expect(updateUserById).toHaveBeenCalledWith(TARGET_ID, { ban_duration: 'none' });
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ event_type: 'Restored Account', severity_level: 'notice' })
		);
	});

	it('reports 404 and logs nothing when the write changes no rows', async () => {
		// The regression this pins: an UPDATE through `api.user_profiles` matched
		// zero rows for an archived target and still returned success, so the trail
		// claimed "Restored Account" while the account stayed archived.
		const { supabase, insert } = makeSupabase({
			permissions: ['users.archive'],
			target: makeTarget({ is_active: false }),
			statusRows: 0
		});
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'active' }), supabase) as never
		);

		expect(result).toMatchObject({ status: 404 });
		expect(insert).not.toHaveBeenCalled();
		expect(updateUserById).not.toHaveBeenCalled();
	});

	it('reports 500 without an audit entry when the RPC fails', async () => {
		const { supabase, insert } = makeSupabase({
			permissions: ['users.archive'],
			updateError: { message: 'database unavailable' }
		});
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'archived' }), supabase) as never
		);

		expect(result).toMatchObject({ status: 500 });
		expect(insert).not.toHaveBeenCalled();
		expect(updateUserById).not.toHaveBeenCalled();
	});

	it('short-circuits when the status already matches', async () => {
		const { supabase, rpc } = makeSupabase({ permissions: ['users.archive'] });
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'active' }), supabase) as never
		);
		expect(result).toMatchObject({ success: true, changed: false });
		expect(rpc).not.toHaveBeenCalledWith('set_user_status', expect.anything());
		expect(updateUserById).not.toHaveBeenCalled();
	});

	it('blocks a non-root from archiving a System Admin (D9/I10)', async () => {
		const { supabase, rpc } = makeSupabase({
			permissions: ['users.archive'],
			target: makeTarget({ role: 'System Admin' })
		});
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'archived' }), supabase) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(rpc).not.toHaveBeenCalledWith('set_user_status', expect.anything());
	});

	it('lets Root archive a System Admin', async () => {
		const { supabase, rpc, insert } = makeSupabase({
			permissions: ['users.archive'],
			isRoot: true,
			target: makeTarget({ role: 'System Admin' })
		});
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'archived' }), supabase) as never
		);
		expect(result).toMatchObject({ success: true, changed: true });
		expect(rpc).toHaveBeenCalledWith('set_user_status', {
			p_user_id: TARGET_ID,
			p_is_active: false
		});
		expect(updateUserById).toHaveBeenCalledWith(TARGET_ID, {
			ban_duration: AUTH_BAN_DURATION
		});
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ event_type: 'Root Archived Account', severity_level: 'warning' })
		);
	});

	it('blocks Root archiving a System Admin without a fresh step-up (RC-3/I5)', async () => {
		hasFreshGovernanceStepUp.mockReturnValue(false);
		const { supabase, rpc } = makeSupabase({
			permissions: ['users.archive'],
			isRoot: true,
			target: makeTarget({ role: 'System Admin' })
		});
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'archived' }), supabase) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(rpc).not.toHaveBeenCalledWith('set_user_status', expect.anything());
	});

	it('does not require step-up for Root to restore a System Admin', async () => {
		hasFreshGovernanceStepUp.mockReturnValue(false);
		const { supabase, rpc } = makeSupabase({
			permissions: ['users.archive'],
			isRoot: true,
			target: makeTarget({ role: 'System Admin', is_active: false })
		});
		const result = await actions.setUserStatus(
			makeActionContext(makeRequest({ user_id: TARGET_ID, status: 'active' }), supabase) as never
		);
		expect(result).toMatchObject({ success: true, changed: true });
		expect(rpc).toHaveBeenCalledWith('set_user_status', {
			p_user_id: TARGET_ID,
			p_is_active: true
		});
		expect(updateUserById).toHaveBeenCalledWith(TARGET_ID, { ban_duration: 'none' });
	});
});

describe('changeRole action', () => {
	it('rejects callers without users.edit', async () => {
		const { supabase, update } = makeSupabase({ permissions: [] });
		const result = await actions.changeRole(
			makeActionContext(makeRequest({ user_id: TARGET_ID, role: 'User Admin' }), supabase) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(update).not.toHaveBeenCalled();
	});

	it('rejects non-System-Admins even with users.edit', async () => {
		const { supabase, update } = makeSupabase({
			permissions: ['users.edit'],
			actorRole: 'User Admin'
		});
		const result = await actions.changeRole(
			makeActionContext(makeRequest({ user_id: TARGET_ID, role: 'Encoder' }), supabase) as never
		);
		expect(result).toMatchObject({
			status: 403,
			data: { roleError: 'Only System Admins can change user roles.' }
		});
		expect(update).not.toHaveBeenCalled();
	});

	it('blocks a System Admin from changing their own role', async () => {
		const { supabase, update } = makeSupabase({
			permissions: ['users.edit'],
			target: makeTarget({ user_id: ADMIN_ID, role: 'System Admin' })
		});
		const result = await actions.changeRole(
			makeActionContext(makeRequest({ user_id: ADMIN_ID, role: 'Encoder' }), supabase) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(update).not.toHaveBeenCalled();
	});

	it('rejects a role that no longer exists', async () => {
		const { supabase, update } = makeSupabase({ permissions: ['users.edit'] });
		const result = await actions.changeRole(
			makeActionContext(makeRequest({ user_id: TARGET_ID, role: 'Ghost Role' }), supabase) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(update).not.toHaveBeenCalled();
	});

	it('changes the role and audits the diff', async () => {
		const { supabase, update, updateEq, insert } = makeSupabase({ permissions: ['users.edit'] });
		const result = await actions.changeRole(
			makeActionContext(makeRequest({ user_id: TARGET_ID, role: 'User Admin' }), supabase) as never
		);

		expect(result).toMatchObject({ success: true, changed: true });
		expect(update).toHaveBeenCalledWith({ role: 'User Admin' });
		expect(updateEq).toHaveBeenCalledWith('user_id', TARGET_ID);
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				event_type: 'Edited Account',
				severity_level: 'warning',
				changes: { Role: { old: 'Encoder', new: 'User Admin' } }
			})
		);
	});

	it('blocks a non-root System Admin from demoting another System Admin', async () => {
		const { supabase, update } = makeSupabase({
			permissions: ['users.edit'],
			actorRole: 'System Admin',
			target: makeTarget({ role: 'System Admin' })
		});
		const result = await actions.changeRole(
			makeActionContext(makeRequest({ user_id: TARGET_ID, role: 'Encoder' }), supabase) as never
		);
		expect(result).toMatchObject({
			status: 403,
			data: { roleError: "Only the Root account can change a System Admin's role." }
		});
		expect(update).not.toHaveBeenCalled();
	});

	it('lets Root demote a System Admin', async () => {
		const { supabase, update, insert } = makeSupabase({
			permissions: ['users.edit'],
			actorRole: 'System Admin',
			isRoot: true,
			target: makeTarget({ role: 'System Admin' })
		});
		const result = await actions.changeRole(
			makeActionContext(makeRequest({ user_id: TARGET_ID, role: 'Encoder' }), supabase) as never
		);
		expect(result).toMatchObject({ success: true, changed: true });
		expect(update).toHaveBeenCalledWith({ role: 'Encoder' });
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				event_type: 'Root Demoted Account',
				changes: { Role: { old: 'System Admin', new: 'Encoder' } }
			})
		);
	});

	it('blocks Root demoting a System Admin without a fresh step-up (RC-3/I5)', async () => {
		hasFreshGovernanceStepUp.mockReturnValue(false);
		const { supabase, update } = makeSupabase({
			permissions: ['users.edit'],
			actorRole: 'System Admin',
			isRoot: true,
			target: makeTarget({ role: 'System Admin' })
		});
		const result = await actions.changeRole(
			makeActionContext(makeRequest({ user_id: TARGET_ID, role: 'Encoder' }), supabase) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(update).not.toHaveBeenCalled();
	});
});

describe('resetPassword action', () => {
	it('rejects callers without users.reset_password', async () => {
		const { supabase } = makeSupabase({ permissions: [] });
		const result = await actions.resetPassword(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(generateLink).not.toHaveBeenCalled();
	});

	it('rejects archived accounts', async () => {
		const { supabase } = makeSupabase({
			permissions: ['users.reset_password'],
			target: makeTarget({ is_active: false })
		});
		const result = await actions.resetPassword(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(generateLink).not.toHaveBeenCalled();
	});

	it('rejects accounts without an email address', async () => {
		const { supabase } = makeSupabase({
			permissions: ['users.reset_password'],
			target: makeTarget({ email: null })
		});
		const result = await actions.resetPassword(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(generateLink).not.toHaveBeenCalled();
	});

	it('emails the recovery link routed through the client callback', async () => {
		const { supabase, insert } = makeSupabase({ permissions: ['users.reset_password'] });
		generateLink.mockResolvedValue({
			data: {
				properties: { action_link: 'https://supabase.test/auth/v1/verify?token=abc&type=recovery' }
			},
			error: null
		});
		sendPasswordResetEmail.mockResolvedValue({ success: true });

		const result = await actions.resetPassword(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);

		expect(generateLink).toHaveBeenCalledWith({
			type: 'recovery',
			email: 'ada@example.com',
			options: { redirectTo: 'http://localhost/auth/callback?type=recovery' }
		});
		// The link goes to the user's inbox, never back to the admin's browser.
		expect(sendPasswordResetEmail).toHaveBeenCalledWith({
			to: 'ada@example.com',
			recipientName: 'Ada Lovelace',
			resetLink: 'https://supabase.test/auth/v1/verify?token=abc&type=recovery',
			siteUrl: 'http://localhost'
		});
		expect(result).toMatchObject({ success: true, emailedTo: 'ada@example.com' });
		expect(result).not.toHaveProperty('resetLink');
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ event_type: 'Reset Account Password', severity_level: 'warning' })
		);
	});

	it('surfaces provider errors instead of a silent success', async () => {
		const { supabase, insert } = makeSupabase({ permissions: ['users.reset_password'] });
		generateLink.mockResolvedValue({ data: null, error: { message: 'rate limited' } });

		const result = await actions.resetPassword(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);

		expect(result).toMatchObject({ status: 500 });
		expect(sendPasswordResetEmail).not.toHaveBeenCalled();
		expect(insert).not.toHaveBeenCalled();
	});

	it('fails without an audit entry when the reset email cannot be sent', async () => {
		const { supabase, insert } = makeSupabase({ permissions: ['users.reset_password'] });
		generateLink.mockResolvedValue({
			data: {
				properties: { action_link: 'https://supabase.test/auth/v1/verify?token=abc&type=recovery' }
			},
			error: null
		});
		sendPasswordResetEmail.mockResolvedValue({ success: false, error: 'invalid API key' });

		const result = await actions.resetPassword(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);

		expect(result).toMatchObject({ status: 500 });
		expect(insert).not.toHaveBeenCalled();
	});
});

describe('resendInvite action', () => {
	it('rejects unauthenticated callers', async () => {
		const { supabase } = makeSupabase({ permissions: ['users.create'] });
		const result = await actions.resendInvite(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase, {
				session: false
			}) as never
		);
		expect(result).toMatchObject({ status: 401 });
		expect(generateLink).not.toHaveBeenCalled();
	});

	it('rejects callers without users.create', async () => {
		const { supabase } = makeSupabase({ permissions: [] });
		const result = await actions.resendInvite(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(generateLink).not.toHaveBeenCalled();
	});

	it('rejects archived accounts', async () => {
		const { supabase } = makeSupabase({
			permissions: ['users.create'],
			target: makeTarget({ has_secret: false, is_active: false })
		});
		const result = await actions.resendInvite(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(generateLink).not.toHaveBeenCalled();
	});

	it('rejects accounts without an email address', async () => {
		const { supabase } = makeSupabase({
			permissions: ['users.create'],
			target: makeTarget({ has_secret: false, email: null })
		});
		const result = await actions.resendInvite(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(generateLink).not.toHaveBeenCalled();
	});

	it('rejects accounts that already completed setup', async () => {
		const { supabase } = makeSupabase({
			permissions: ['users.create'],
			target: makeTarget({ has_secret: true })
		});
		const result = await actions.resendInvite(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(generateLink).not.toHaveBeenCalled();
	});

	it('emails a fresh invite link routed through the client callback', async () => {
		const { supabase, insert } = makeSupabase({
			permissions: ['users.create'],
			target: makeTarget({ has_secret: false })
		});
		generateLink.mockResolvedValue({
			data: {
				properties: { action_link: 'https://supabase.test/auth/v1/verify?token=abc&type=invite' }
			},
			error: null
		});
		sendInviteEmail.mockResolvedValue({ success: true });

		const result = await actions.resendInvite(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);

		expect(generateLink).toHaveBeenCalledWith({
			type: 'invite',
			email: 'ada@example.com',
			options: { redirectTo: 'http://localhost/auth/callback' }
		});
		// The link goes to the user's inbox, never back to the admin's browser.
		expect(sendInviteEmail).toHaveBeenCalledWith({
			to: 'ada@example.com',
			recipientName: 'Ada Lovelace',
			inviteLink: 'https://supabase.test/auth/v1/verify?token=abc&type=invite',
			siteUrl: 'http://localhost'
		});
		expect(result).toMatchObject({ success: true, emailedTo: 'ada@example.com' });
		expect(result).not.toHaveProperty('inviteLink');
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ event_type: 'Resent Invitation', severity_level: 'notice' })
		);
	});

	it('surfaces provider errors instead of a silent success', async () => {
		const { supabase, insert } = makeSupabase({
			permissions: ['users.create'],
			target: makeTarget({ has_secret: false })
		});
		generateLink.mockResolvedValue({ data: null, error: { message: 'rate limited' } });

		const result = await actions.resendInvite(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);

		expect(result).toMatchObject({ status: 500 });
		expect(sendInviteEmail).not.toHaveBeenCalled();
		expect(insert).not.toHaveBeenCalled();
	});

	it('fails without an audit entry when the invite email cannot be sent', async () => {
		const { supabase, insert } = makeSupabase({
			permissions: ['users.create'],
			target: makeTarget({ has_secret: false })
		});
		generateLink.mockResolvedValue({
			data: {
				properties: { action_link: 'https://supabase.test/auth/v1/verify?token=abc&type=invite' }
			},
			error: null
		});
		sendInviteEmail.mockResolvedValue({ success: false, error: 'invalid API key' });

		const result = await actions.resendInvite(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);

		expect(result).toMatchObject({ status: 500 });
		expect(insert).not.toHaveBeenCalled();
	});
});

describe('deleteUser action', () => {
	it('rejects unauthenticated callers', async () => {
		const { supabase } = makeSupabase({ permissions: ['users.delete'] });
		const result = await actions.deleteUser(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase, {
				session: false
			}) as never
		);
		expect(result).toMatchObject({ status: 401 });
		expect(deleteUser).not.toHaveBeenCalled();
	});

	it('rejects callers without users.delete', async () => {
		const { supabase } = makeSupabase({ permissions: [] });
		const result = await actions.deleteUser(
			makeActionContext(
				makeRequest({ user_id: TARGET_ID, confirmation: 'DELETE' }),
				supabase
			) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(deleteUser).not.toHaveBeenCalled();
	});

	it('requires the DELETE confirmation phrase', async () => {
		const { supabase } = makeSupabase({ permissions: ['users.delete'] });
		const result = await actions.deleteUser(
			makeActionContext(makeRequest({ user_id: TARGET_ID }), supabase) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(deleteUser).not.toHaveBeenCalled();
	});

	it('blocks deleting your own account', async () => {
		const { supabase } = makeSupabase({ permissions: ['users.delete'] });
		const result = await actions.deleteUser(
			makeActionContext(
				makeRequest({ user_id: ADMIN_ID, confirmation: 'DELETE' }),
				supabase
			) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(deleteUser).not.toHaveBeenCalled();
	});

	it('blocks deleting an active account', async () => {
		const { supabase } = makeSupabase({
			permissions: ['users.delete'],
			target: makeTarget({ is_active: true })
		});
		const result = await actions.deleteUser(
			makeActionContext(
				makeRequest({ user_id: TARGET_ID, confirmation: 'DELETE' }),
				supabase
			) as never
		);
		expect(result).toMatchObject({ status: 400 });
		expect(deleteUser).not.toHaveBeenCalled();
	});

	it('deletes an archived account and writes a danger audit entry', async () => {
		const { supabase, insert } = makeSupabase({
			permissions: ['users.delete'],
			target: makeTarget({ is_active: false })
		});
		deleteUser.mockResolvedValue({ error: null });

		const result = await actions.deleteUser(
			makeActionContext(
				makeRequest({ user_id: TARGET_ID, confirmation: 'DELETE' }),
				supabase
			) as never
		);

		expect(deleteUser).toHaveBeenCalledWith(TARGET_ID);
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ event_type: 'Deleted Account', severity_level: 'danger' })
		);
		expect(result).toMatchObject({ success: true, deletedName: 'Ada Lovelace' });
	});

	it('surfaces provider errors without an audit entry', async () => {
		const { supabase, insert } = makeSupabase({
			permissions: ['users.delete'],
			target: makeTarget({ is_active: false })
		});
		deleteUser.mockResolvedValue({ error: { message: 'database unavailable' } });

		const result = await actions.deleteUser(
			makeActionContext(
				makeRequest({ user_id: TARGET_ID, confirmation: 'DELETE' }),
				supabase
			) as never
		);

		expect(result).toMatchObject({ status: 500 });
		expect(insert).not.toHaveBeenCalled();
	});

	it('blocks a non-root from deleting a System Admin (D9/I10)', async () => {
		const { supabase } = makeSupabase({
			permissions: ['users.delete'],
			target: makeTarget({ role: 'System Admin', is_active: false })
		});
		const result = await actions.deleteUser(
			makeActionContext(
				makeRequest({ user_id: TARGET_ID, confirmation: 'DELETE' }),
				supabase
			) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(deleteUser).not.toHaveBeenCalled();
	});

	it('lets Root delete an archived System Admin', async () => {
		const { supabase, insert } = makeSupabase({
			permissions: ['users.delete'],
			isRoot: true,
			target: makeTarget({ role: 'System Admin', is_active: false })
		});
		deleteUser.mockResolvedValue({ error: null });

		const result = await actions.deleteUser(
			makeActionContext(
				makeRequest({ user_id: TARGET_ID, confirmation: 'DELETE' }),
				supabase
			) as never
		);

		expect(result).toMatchObject({ success: true });
		expect(deleteUser).toHaveBeenCalledWith(TARGET_ID);
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ event_type: 'Root Deleted Account', severity_level: 'danger' })
		);
	});

	it('blocks Root deleting a System Admin without a fresh step-up (RC-3/I5)', async () => {
		hasFreshGovernanceStepUp.mockReturnValue(false);
		const { supabase } = makeSupabase({
			permissions: ['users.delete'],
			isRoot: true,
			target: makeTarget({ role: 'System Admin', is_active: false })
		});
		const result = await actions.deleteUser(
			makeActionContext(
				makeRequest({ user_id: TARGET_ID, confirmation: 'DELETE' }),
				supabase
			) as never
		);
		expect(result).toMatchObject({ status: 403 });
		expect(deleteUser).not.toHaveBeenCalled();
	});
});
