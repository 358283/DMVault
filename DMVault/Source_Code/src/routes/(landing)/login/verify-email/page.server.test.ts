import { createServiceClient } from '$lib/server/supabase/admin';
import { sendLoginCodeEmail } from '$lib/server/services/email';
import { issueStepUpCookie } from '$lib/server/services/step-up';
import { insertAuditLog } from '$lib/server/services/audit';
import { recordSuccessfulLogin } from '$lib/server/services/login-security';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

vi.mock('$lib/server/supabase/admin', () => ({
	createServiceClient: vi.fn()
}));
vi.mock('$lib/server/services/email', () => ({
	sendLoginCodeEmail: vi.fn()
}));
vi.mock('$lib/server/services/step-up', () => ({
	issueStepUpCookie: vi.fn()
}));
vi.mock('$lib/server/services/audit', () => ({
	insertAuditLog: vi.fn()
}));
vi.mock('$lib/server/services/login-security', () => ({
	recordSuccessfulLogin: vi.fn()
}));

const mockedCreateServiceClient = vi.mocked(createServiceClient);
const mockedSendLoginCodeEmail = vi.mocked(sendLoginCodeEmail);
const mockedIssueStepUpCookie = vi.mocked(issueStepUpCookie);
const mockedInsertAuditLog = vi.mocked(insertAuditLog);
const mockedRecordSuccessfulLogin = vi.mocked(recordSuccessfulLogin);

beforeEach(() => {
	vi.clearAllMocks();
});

const SESSION = { user: { id: 'user-1', email: 'ada@example.com' } };
const safeGetSession = vi.fn().mockResolvedValue({ session: SESSION });

function makeUserSupabase() {
	const single = vi.fn().mockResolvedValue({
		data: { first_name: 'Ada', middle_name: null, last_name: 'Lovelace' },
		error: null
	});
	const eq = vi.fn().mockReturnValue({ single });
	const select = vi.fn().mockReturnValue({ eq });
	const from = vi.fn().mockReturnValue({ select });
	const schema = vi.fn().mockReturnValue({ from });
	return { schema };
}

function makeContext(extra: Record<string, unknown> = {}) {
	return {
		request: new Request('http://localhost/login/verify-email', { method: 'POST' }),
		locals: { supabase: makeUserSupabase(), safeGetSession },
		url: new URL('http://localhost/login/verify-email'),
		cookies: {},
		getClientAddress: () => '::1',
		...extra
	};
}

describe('verify-email email actions', () => {
	it('sendCode issues a code and emails it', async () => {
		const rpc = vi.fn().mockResolvedValue({ error: null });
		const schema = vi.fn().mockReturnValue({ rpc });
		mockedCreateServiceClient.mockReturnValue({ schema } as never);
		mockedSendLoginCodeEmail.mockResolvedValue({ success: true });

		const result = await actions.sendCode(makeContext() as never);

		expect(result).toEqual({ sent: true });
		expect(schema).toHaveBeenCalledWith('api');
		expect(rpc).toHaveBeenCalledWith('issue_email_otp', {
			p_user_id: 'user-1',
			p_code_hash: expect.any(String)
		});
		expect(mockedSendLoginCodeEmail).toHaveBeenCalledWith({
			to: 'ada@example.com',
			code: expect.stringMatching(/^\d{6}$/),
			expiresInMinutes: 5,
			siteUrl: 'http://localhost'
		});
		expect(mockedInsertAuditLog).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ eventType: 'Email Login Code Sent' })
		);
	});

	it('sendCode surfaces the rate-limit error from the RPC', async () => {
		const rpc = vi.fn().mockResolvedValue({ error: { message: 'EMAIL_OTP_RATE_LIMITED' } });
		const schema = vi.fn().mockReturnValue({ rpc });
		mockedCreateServiceClient.mockReturnValue({ schema } as never);

		const result = await actions.sendCode(makeContext() as never);

		expect(result).toMatchObject({ status: 429 });
		expect(mockedSendLoginCodeEmail).not.toHaveBeenCalled();
	});

	it('verifyCode rejects a non-numeric code before calling the RPC', async () => {
		const result = await actions.verifyCode(
			makeContext({
				request: new Request('http://localhost/login/verify-email', {
					method: 'POST',
					body: new URLSearchParams({ code: 'abc' })
				})
			}) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(mockedCreateServiceClient).not.toHaveBeenCalled();
	});

	it('verifyCode issues the step-up cookie and redirects on success', async () => {
		const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
		const schema = vi.fn().mockReturnValue({ rpc });
		mockedCreateServiceClient.mockReturnValue({ schema } as never);

		await expect(
			actions.verifyCode(
				makeContext({
					request: new Request('http://localhost/login/verify-email', {
						method: 'POST',
						body: new URLSearchParams({ code: '123456' })
					})
				}) as never
			)
		).rejects.toMatchObject({ status: 303, location: '/dashboard' });

		expect(rpc).toHaveBeenCalledWith('verify_email_otp', {
			p_user_id: 'user-1',
			p_code_hash: expect.any(String)
		});
		expect(mockedIssueStepUpCookie).toHaveBeenCalledWith('user-1', {}, false);
		expect(mockedRecordSuccessfulLogin).toHaveBeenCalledWith(
			expect.objectContaining({
				actorId: 'user-1',
				actorEmail: 'ada@example.com',
				ipAddress: '127.0.0.1',
				details: expect.stringContaining('Email Code Verified'),
				siteUrl: 'http://localhost'
			})
		);
	});

	it('verifyCode fails when the code does not match', async () => {
		const rpc = vi.fn().mockResolvedValue({ data: false, error: null });
		const schema = vi.fn().mockReturnValue({ rpc });
		mockedCreateServiceClient.mockReturnValue({ schema } as never);

		const result = await actions.verifyCode(
			makeContext({
				request: new Request('http://localhost/login/verify-email', {
					method: 'POST',
					body: new URLSearchParams({ code: '000000' })
				})
			}) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(mockedIssueStepUpCookie).not.toHaveBeenCalled();
	});
});
