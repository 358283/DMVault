import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions, load } from './+page.server';

const { recordSuccessfulLoginMock } = vi.hoisted(() => ({
	recordSuccessfulLoginMock: vi.fn()
}));

vi.mock('$lib/server/services/login-security', () => ({
	recordSuccessfulLogin: recordSuccessfulLoginMock
}));

const validPayload = {
	password: 'correct horse battery staple',
	confirmPassword: 'correct horse battery staple',
	encrypted_private_key: 'enc-priv-key',
	public_key: 'pub-key',
	pk_salt: 'salt',
	pk_nonce: 'nonce',
	recovery_encrypted_private_key: 'recovery-enc-priv-key',
	recovery_salt: 'recovery-salt',
	recovery_nonce: 'recovery-nonce'
};

const completeSecret = {
	user_id: '123e4567-e89b-42d3-a456-426614174000',
	encrypted_private_key: 'enc-priv-key',
	public_key: 'pub-key',
	pk_salt: 'salt',
	pk_nonce: 'nonce',
	recovery_encrypted_private_key: 'recovery-enc-priv-key',
	recovery_salt: 'recovery-salt',
	recovery_nonce: 'recovery-nonce',
	recovery_confirmed_at: '2026-08-02T00:00:00.000Z'
};

const session = { user: { id: completeSecret.user_id, email: 'invitee@example.com' } };

const makeSupabase = () => {
	const updateUser = vi.fn().mockResolvedValue({ error: null });
	const insertSecret = vi.fn().mockResolvedValue({ error: null });
	const insertAudit = vi.fn().mockResolvedValue({ error: null });
	const maybeSingleSecret = vi.fn().mockResolvedValue({ data: null });
	const singleProfile = vi.fn().mockResolvedValue({
		data: { first_name: 'Ada', middle_name: null, last_name: 'Lovelace' }
	});

	const supabase = {
		auth: { updateUser },
		schema: vi.fn(() => ({
			from: (table: string) => {
				if (table === 'user_secret') {
					return {
						insert: insertSecret,
						select: () => ({ maybeSingle: maybeSingleSecret })
					};
				}
				if (table === 'user_profiles') {
					return { select: () => ({ eq: () => ({ single: singleProfile }) }) };
				}
				if (table === 'audit_logs') {
					return { insert: insertAudit };
				}
				throw new Error(`Unexpected table: ${table}`);
			}
		}))
	};

	return { supabase, updateUser, insertSecret, insertAudit, maybeSingleSecret, singleProfile };
};

const makeRequest = (data: Record<string, string>) =>
	new Request('http://localhost/setup', {
		method: 'POST',
		body: new URLSearchParams(data)
	});

const makeActionContext = (
	request: Request,
	supabase: unknown,
	activeSession: unknown = session
) => ({
	request,
	locals: {
		supabase,
		safeGetSession: vi.fn().mockResolvedValue({ session: activeSession })
	},
	getClientAddress: () => '::1',
	url: new URL('http://localhost/setup')
});

const makeLoadContext = (supabase: unknown, activeSession: unknown = session) => ({
	locals: {
		supabase,
		safeGetSession: vi.fn().mockResolvedValue({ session: activeSession })
	}
});

beforeEach(() => {
	vi.clearAllMocks();
});

describe('setup load', () => {
	it('redirects to /login without a session', async () => {
		const { supabase } = makeSupabase();
		await expect(load(makeLoadContext(supabase, null) as never)).rejects.toMatchObject({
			status: 303,
			location: '/login'
		});
	});

	it('redirects to /dashboard when the key bootstrap is already complete', async () => {
		const { supabase, maybeSingleSecret } = makeSupabase();
		maybeSingleSecret.mockResolvedValue({ data: completeSecret });
		await expect(load(makeLoadContext(supabase) as never)).rejects.toMatchObject({
			status: 303,
			location: '/dashboard'
		});
	});

	it('returns the form when the invitee has no key record yet', async () => {
		const { supabase } = makeSupabase();
		const result = await load(makeLoadContext(supabase) as never);
		expect(result).toHaveProperty('form');
	});
});

describe('setupAccount action', () => {
	it('rejects incomplete key payloads before calling Supabase', async () => {
		const { supabase, updateUser } = makeSupabase();
		const result = await actions.setupAccount(
			makeActionContext(
				makeRequest({ password: 'short', confirmPassword: 'short' }),
				supabase
			) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(updateUser).not.toHaveBeenCalled();
	});

	it('rejects mismatched passwords before calling Supabase', async () => {
		const { supabase, updateUser } = makeSupabase();
		const result = await actions.setupAccount(
			makeActionContext(
				makeRequest({ ...validPayload, confirmPassword: 'different password' }),
				supabase
			) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(updateUser).not.toHaveBeenCalled();
	});

	it('returns 401 when the invite session has expired', async () => {
		const { supabase, updateUser } = makeSupabase();
		const result = await actions.setupAccount(
			makeActionContext(makeRequest(validPayload), supabase, null) as never
		);

		expect(result).toMatchObject({ status: 401 });
		expect(updateUser).not.toHaveBeenCalled();
	});

	it('surfaces a password update failure', async () => {
		const { supabase, updateUser, insertSecret } = makeSupabase();
		updateUser.mockResolvedValue({ error: { message: 'Weak password' } });
		const result = await actions.setupAccount(
			makeActionContext(makeRequest(validPayload), supabase) as never
		);

		expect(result).toMatchObject({ status: 500 });
		expect(insertSecret).not.toHaveBeenCalled();
	});

	it('reports when the password was set but the key insert failed', async () => {
		const { supabase, insertSecret } = makeSupabase();
		insertSecret.mockResolvedValue({ error: { message: 'duplicate key' } });
		const result = (await actions.setupAccount(
			makeActionContext(makeRequest(validPayload), supabase) as never
		)) as unknown as { status: number; data: { form: { message?: string } } };

		expect(result.status).toBe(500);
		expect(result.data.form.message).toContain('Password was set but master key setup failed');
		expect(recordSuccessfulLoginMock).not.toHaveBeenCalled();
	});

	it('sets the password, stores the key record, audits, and redirects to 2FA setup', async () => {
		const { supabase, updateUser, insertSecret } = makeSupabase();

		await expect(
			actions.setupAccount(makeActionContext(makeRequest(validPayload), supabase) as never)
		).rejects.toMatchObject({ status: 303, location: '/login/setup-2fa' });

		expect(updateUser).toHaveBeenCalledWith({ password: validPayload.password });
		expect(insertSecret).toHaveBeenCalledWith(
			expect.objectContaining({
				user_id: session.user.id,
				encrypted_private_key: validPayload.encrypted_private_key,
				recovery_confirmed_at: expect.any(String)
			})
		);
		expect(recordSuccessfulLoginMock).toHaveBeenCalledWith(
			expect.objectContaining({
				actorId: session.user.id,
				actorEmail: 'invitee@example.com',
				ipAddress: '127.0.0.1',
				details: expect.stringContaining('completed first-time account setup'),
				siteUrl: 'http://localhost'
			})
		);
	});
});
