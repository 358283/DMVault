import { getAccountStatus } from '$lib/server/services/account-status';
import { insertAuditLog } from '$lib/server/services/audit';
import { auditEmailInjectionAttempt } from '$lib/server/services/injection-guard';
import { createServiceClient } from '$lib/server/supabase/admin';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

vi.mock('$lib/server/supabase/admin', () => ({
	createServiceClient: vi.fn()
}));
vi.mock('$lib/server/services/injection-guard', () => ({
	auditEmailInjectionAttempt: vi.fn()
}));
vi.mock('$lib/server/services/account-status', () => ({
	getAccountStatus: vi.fn()
}));
vi.mock('$lib/server/services/audit', () => ({
	insertAuditLog: vi.fn()
}));

const mockedCreateServiceClient = vi.mocked(createServiceClient);
const mockedAuditEmailInjectionAttempt = vi.mocked(auditEmailInjectionAttempt);
const mockedGetAccountStatus = vi.mocked(getAccountStatus);
const mockedInsertAuditLog = vi.mocked(insertAuditLog);

beforeEach(() => {
	vi.clearAllMocks();
	mockedGetAccountStatus.mockResolvedValue({ status: 'active', profile: null });
});

const makeRequest = (email: string, password: string) =>
	new Request('http://localhost/login', {
		method: 'POST',
		body: new URLSearchParams({ email, password })
	});

const makeContext = (request: Request, supabase: unknown) => ({
	request,
	locals: { supabase },
	getClientAddress: () => '::1'
});

/** Returns a service client where `schema('api').rpc(name)` resolves from a name→response map. */
function mockServiceRpc(responses: Record<string, unknown>) {
	const rpc = vi.fn(async (name: string) => {
		if (name in responses) {
			const value = responses[name];
			return typeof value === 'function' ? value() : value;
		}
		return { data: null, error: null };
	});
	const schema = vi.fn().mockReturnValue({ rpc });
	mockedCreateServiceClient.mockReturnValue({ schema } as never);
	return { rpc, schema };
}

describe('login action', () => {
	it('rejects invalid form data before calling Supabase', async () => {
		const signInWithPassword = vi.fn();
		const result = await actions.login(
			makeContext(makeRequest('not-an-email', 'short'), {
				auth: { signInWithPassword }
			}) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(signInWithPassword).not.toHaveBeenCalled();
		expect(mockedCreateServiceClient).not.toHaveBeenCalled();
	});

	it('scans the raw email for markup on invalid input without changing the response', async () => {
		const signInWithPassword = vi.fn();
		const result = await actions.login(
			makeContext(makeRequest('<script>alert(1)</script>@example.com', 'long-enough'), {
				auth: { signInWithPassword }
			}) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(signInWithPassword).not.toHaveBeenCalled();
		expect(mockedAuditEmailInjectionAttempt).toHaveBeenCalledTimes(1);
		expect(mockedAuditEmailInjectionAttempt).toHaveBeenCalledWith(expect.any(Request), '127.0.0.1');
	});

	it('does not run the injection scan on a valid submission', async () => {
		const signInWithPassword = vi.fn().mockResolvedValue({ error: null });
		const getAuthenticatorAssuranceLevel = vi.fn().mockResolvedValue({
			data: { nextLevel: 'aal2' }
		});

		mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: false, locked_until: null, lockout_tier: 0 }
			},
			reset_login_attempts: { data: null, error: null }
		});

		await expect(
			actions.login(
				makeContext(makeRequest('mfa@example.com', 'correct horse battery staple'), {
					auth: { signInWithPassword, mfa: { getAuthenticatorAssuranceLevel } }
				}) as never
			)
		).rejects.toMatchObject({ status: 303, location: '/login/verify-2fa' });

		expect(mockedAuditEmailInjectionAttempt).not.toHaveBeenCalled();
	});

	it('rejects an over-long email before calling Supabase', async () => {
		const signInWithPassword = vi.fn();
		const tooLongEmail = `${'a'.repeat(243)}@example.com`;

		const result = await actions.login(
			makeContext(makeRequest(tooLongEmail, 'correct horse battery staple'), {
				auth: { signInWithPassword }
			}) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(signInWithPassword).not.toHaveBeenCalled();
		expect(mockedCreateServiceClient).not.toHaveBeenCalled();
	});

	it('rejects an over-long password before calling Supabase', async () => {
		const signInWithPassword = vi.fn();

		const result = await actions.login(
			makeContext(makeRequest('user@example.com', 'x'.repeat(129)), {
				auth: { signInWithPassword }
			}) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(signInWithPassword).not.toHaveBeenCalled();
		expect(mockedCreateServiceClient).not.toHaveBeenCalled();
	});

	it('returns generic 401 when account is locked (enumeration-safe)', async () => {
		const signInWithPassword = vi.fn();
		mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: true, locked_until: '2026-01-01', lockout_tier: 1 }
			}
		});

		const result = await actions.login(
			makeContext(makeRequest('locked@example.com', 'correct horse battery staple'), {
				auth: { signInWithPassword }
			}) as never
		);

		expect(result).toMatchObject({ status: 401 });
		expect(signInWithPassword).not.toHaveBeenCalled();
	});

	it('returns generic 401 on a single failed login and calls process_failed_login', async () => {
		const signInWithPassword = vi
			.fn()
			.mockResolvedValue({ error: { message: 'Invalid credentials' } });

		const { rpc } = mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: false, locked_until: null, lockout_tier: 0 }
			},
			process_failed_login: {
				data: {
					locked: false,
					is_known: true,
					attempt_count: 1,
					lockout_tier: 0,
					locked_until: null
				}
			}
		});

		const result = await actions.login(
			makeContext(makeRequest('user@example.com', 'wrong-password'), {
				auth: { signInWithPassword }
			}) as never
		);

		expect(result).toMatchObject({ status: 401 });
		expect(signInWithPassword).toHaveBeenCalledWith({
			email: 'user@example.com',
			password: 'wrong-password'
		});
		expect(rpc).toHaveBeenCalledWith('pre_check_login_lockout', { p_email: 'user@example.com' });
		expect(rpc).toHaveBeenCalledWith('process_failed_login', {
			p_email: 'user@example.com',
			p_ip_address: '127.0.0.1'
		});
	});

	it('triggers lockout on the 5th known-account failure (via process_failed_login)', async () => {
		const email = 'known@example.com';
		const signInWithPassword = vi
			.fn()
			.mockResolvedValue({ error: { message: 'Invalid credentials' } });

		const { rpc } = mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: false, locked_until: null, lockout_tier: 0 }
			},
			process_failed_login: {
				data: {
					locked: true,
					is_known: true,
					attempt_count: 5,
					lockout_tier: 1,
					locked_until: '2026-01-01T00:01:00Z'
				}
			}
		});

		const result = await actions.login(
			makeContext(makeRequest(email, 'wrong-password'), {
				auth: { signInWithPassword }
			}) as never
		);

		expect(result).toMatchObject({ status: 401 });
		expect(rpc).toHaveBeenCalledWith('process_failed_login', {
			p_email: email,
			p_ip_address: '127.0.0.1'
		});
	});

	it('triggers lockout on the 3rd unknown-account failure', async () => {
		const email = 'nobody@example.com';
		const signInWithPassword = vi
			.fn()
			.mockResolvedValue({ error: { message: 'Invalid credentials' } });

		mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: false, locked_until: null, lockout_tier: 0 }
			},
			process_failed_login: {
				data: {
					locked: true,
					is_known: false,
					attempt_count: 3,
					lockout_tier: 1,
					locked_until: '2026-01-01T00:01:00Z'
				}
			}
		});

		const result = await actions.login(
			makeContext(makeRequest(email, 'wrong-password'), {
				auth: { signInWithPassword }
			}) as never
		);

		expect(result).toMatchObject({ status: 401 });
	});

	it('resets attempts on successful login and redirects with MFA', async () => {
		const signInWithPassword = vi.fn().mockResolvedValue({ error: null });
		const getAuthenticatorAssuranceLevel = vi.fn().mockResolvedValue({
			data: { nextLevel: 'aal2' }
		});

		const { rpc } = mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: false, locked_until: null, lockout_tier: 0 }
			},
			reset_login_attempts: { data: null, error: null }
		});

		await expect(
			actions.login(
				makeContext(makeRequest('mfa@example.com', 'correct horse battery staple'), {
					auth: { signInWithPassword, mfa: { getAuthenticatorAssuranceLevel } }
				}) as never
			)
		).rejects.toMatchObject({ status: 303, location: '/login/verify-2fa' });

		expect(rpc).toHaveBeenCalledWith('reset_login_attempts', {
			p_email: 'mfa@example.com'
		});
	});

	it('redirects new users to MFA setup', async () => {
		const signInWithPassword = vi.fn().mockResolvedValue({ error: null });
		const getAuthenticatorAssuranceLevel = vi.fn().mockResolvedValue({
			data: { nextLevel: 'aal1' }
		});

		mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: false, locked_until: null, lockout_tier: 0 }
			},
			reset_login_attempts: { data: null, error: null }
		});

		await expect(
			actions.login(
				makeContext(makeRequest('new-user@example.com', 'correct horse battery staple'), {
					auth: { signInWithPassword, mfa: { getAuthenticatorAssuranceLevel } }
				}) as never
			)
		).rejects.toMatchObject({ status: 303, location: '/login/setup-2fa' });
	});

	it('blocks an archived account after credential verification (enumeration-safe)', async () => {
		const signInWithPassword = vi.fn().mockResolvedValue({
			data: { user: { id: 'u-archived' }, session: {} },
			error: null
		});
		const signOut = vi.fn().mockResolvedValue({ error: null });
		const getAuthenticatorAssuranceLevel = vi.fn();

		mockedGetAccountStatus.mockResolvedValue({
			status: 'archived',
			profile: {
				user_id: 'u-archived',
				role: 'Encoder',
				first_name: 'Ada',
				middle_name: null,
				last_name: 'Lovelace',
				is_active: false,
				contact_number: null,
				address: null,
				created_at: '2026-01-01T00:00:00.000Z',
				updated_at: '2026-01-01T00:00:00.000Z'
			}
		});

		const { rpc } = mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: false, locked_until: null, lockout_tier: 0 }
			}
		});

		const result = await actions.login(
			makeContext(makeRequest('archived@example.com', 'correct horse battery staple'), {
				auth: { signInWithPassword, signOut, mfa: { getAuthenticatorAssuranceLevel } }
			}) as never
		);

		expect(result).toMatchObject({ status: 401 });
		expect(signOut).toHaveBeenCalledTimes(1);
		expect(getAuthenticatorAssuranceLevel).not.toHaveBeenCalled();
		expect(rpc).not.toHaveBeenCalledWith('reset_login_attempts', expect.anything());
		expect(mockedInsertAuditLog).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				actorId: 'u-archived',
				eventType: 'Archived Account Login Blocked',
				severityLevel: 'warning'
			})
		);
	});

	it('proceeds to MFA when the status lookup is unavailable (fail open)', async () => {
		mockedGetAccountStatus.mockResolvedValue({ status: 'unavailable', profile: null });
		const signInWithPassword = vi.fn().mockResolvedValue({ error: null });
		const getAuthenticatorAssuranceLevel = vi.fn().mockResolvedValue({
			data: { nextLevel: 'aal2' }
		});

		const { rpc } = mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: false, locked_until: null, lockout_tier: 0 }
			},
			reset_login_attempts: { data: null, error: null }
		});

		await expect(
			actions.login(
				makeContext(makeRequest('staff@example.com', 'correct horse battery staple'), {
					auth: { signInWithPassword, mfa: { getAuthenticatorAssuranceLevel } }
				}) as never
			)
		).rejects.toMatchObject({ status: 303, location: '/login/verify-2fa' });

		expect(rpc).toHaveBeenCalledWith('reset_login_attempts', { p_email: 'staff@example.com' });
		expect(mockedInsertAuditLog).not.toHaveBeenCalled();
	});

	it('is enumeration-safe: same error for unknown, wrong password, and locked', async () => {
		// Unknown account → generic error
		mockServiceRpc({
			pre_check_login_lockout: { data: { locked: false, locked_until: null, lockout_tier: 0 } },
			process_failed_login: {
				data: {
					locked: false,
					is_known: false,
					attempt_count: 1,
					lockout_tier: 0,
					locked_until: null
				}
			}
		});
		const signIn1 = vi.fn().mockResolvedValue({ error: { message: 'Invalid credentials' } });
		const r1 = await actions.login(
			makeContext(makeRequest('nobody@example.com', 'wrong-password'), {
				auth: { signInWithPassword: signIn1 }
			}) as never
		);
		expect(r1).toMatchObject({ status: 401 });

		// Known account, wrong password → same generic error
		vi.clearAllMocks();
		mockServiceRpc({
			pre_check_login_lockout: { data: { locked: false, locked_until: null, lockout_tier: 0 } },
			process_failed_login: {
				data: {
					locked: false,
					is_known: true,
					attempt_count: 2,
					lockout_tier: 0,
					locked_until: null
				}
			}
		});
		const signIn2 = vi.fn().mockResolvedValue({ error: { message: 'Invalid credentials' } });
		const r2 = await actions.login(
			makeContext(makeRequest('real@example.com', 'wrong-password'), {
				auth: { signInWithPassword: signIn2 }
			}) as never
		);
		expect(r2).toMatchObject({ status: 401 });

		// Locked account → same generic error, signIn NOT called
		vi.clearAllMocks();
		mockServiceRpc({
			pre_check_login_lockout: {
				data: { locked: true, locked_until: '2026-01-01', lockout_tier: 3 }
			}
		});
		const signIn3 = vi.fn();
		const r3 = await actions.login(
			makeContext(makeRequest('real@example.com', 'correct'), {
				auth: { signInWithPassword: signIn3 }
			}) as never
		);
		expect(r3).toMatchObject({ status: 401 });
		expect(signIn3).not.toHaveBeenCalled();
	});
});
