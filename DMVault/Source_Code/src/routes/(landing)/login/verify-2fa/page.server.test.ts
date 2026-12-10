import { recordSuccessfulLogin } from '$lib/server/services/login-security';
import { issueStepUpCookie } from '$lib/server/services/step-up';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

vi.mock('$lib/server/services/login-security', () => ({
	recordSuccessfulLogin: vi.fn()
}));
vi.mock('$lib/server/services/step-up', () => ({
	issueStepUpCookie: vi.fn()
}));

const mockedRecordSuccessfulLogin = vi.mocked(recordSuccessfulLogin);
const mockedIssueStepUpCookie = vi.mocked(issueStepUpCookie);

beforeEach(() => {
	vi.clearAllMocks();
});

const SESSION = { user: { id: 'user-1', email: 'root@example.com' } };
const safeGetSession = vi.fn().mockResolvedValue({ session: SESSION });
const FACTOR_ID = '11111111-1111-4111-8111-111111111111';

/**
 * Mocks the two Supabase surfaces the action touches: the MFA challenge/verify
 * pair and the profile lookup used for the audit entry.
 */
function makeSupabase({
	challengeError = null as { message: string } | null,
	verifyError = null as { message: string } | null
} = {}) {
	const challenge = vi.fn().mockResolvedValue({
		data: challengeError ? null : { id: 'challenge-1' },
		error: challengeError
	});
	const verify = vi.fn().mockResolvedValue({ error: verifyError });
	const auth = { mfa: { challenge, verify } };

	const single = vi.fn().mockResolvedValue({
		data: { first_name: 'Root', middle_name: null, last_name: 'Account' },
		error: null
	});
	const eq = vi.fn().mockReturnValue({ single });
	const select = vi.fn().mockReturnValue({ eq });
	const from = vi.fn().mockReturnValue({ select });
	const schema = vi.fn().mockReturnValue({ from });

	return { supabase: { auth, schema }, challenge, verify };
}

function makeContext(supabase: unknown, body: Record<string, string>) {
	return {
		request: new Request('http://localhost/login/verify-2fa', {
			method: 'POST',
			body: new URLSearchParams(body)
		}),
		locals: { supabase, safeGetSession },
		url: new URL('http://localhost/login/verify-2fa'),
		cookies: {},
		getClientAddress: () => '::1'
	};
}

describe('verify-2fa authenticate action', () => {
	it('rejects a malformed code before creating a challenge', async () => {
		const { supabase, challenge } = makeSupabase();

		const result = await actions.verify(
			makeContext(supabase, { code: 'abc', factorId: FACTOR_ID }) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(challenge).not.toHaveBeenCalled();
		expect(mockedIssueStepUpCookie).not.toHaveBeenCalled();
	});

	it('rejects a non-digit code before creating a challenge', async () => {
		const { supabase, challenge } = makeSupabase();

		const result = await actions.verify(
			makeContext(supabase, { code: 'abcdef', factorId: FACTOR_ID }) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(challenge).not.toHaveBeenCalled();
	});

	it('rejects a non-UUID factorId before creating a challenge', async () => {
		const { supabase, challenge } = makeSupabase();

		const result = await actions.verify(
			makeContext(supabase, { code: '123456', factorId: 'factor-1' }) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(challenge).not.toHaveBeenCalled();
	});

	it('fails when the MFA challenge cannot be created', async () => {
		const { supabase } = makeSupabase({ challengeError: { message: 'boom' } });

		const result = await actions.verify(
			makeContext(supabase, { code: '123456', factorId: FACTOR_ID }) as never
		);

		expect(result).toMatchObject({ status: 500 });
		expect(mockedIssueStepUpCookie).not.toHaveBeenCalled();
	});

	it('does not issue a step-up cookie when the code is rejected', async () => {
		const { supabase } = makeSupabase({ verifyError: { message: 'invalid' } });

		const result = await actions.verify(
			makeContext(supabase, { code: '123456', factorId: FACTOR_ID }) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(mockedIssueStepUpCookie).not.toHaveBeenCalled();
	});

	/**
	 * Regression: the authenticator-app path reaches AAL2 natively, so it used
	 * to skip the step-up cookie entirely — leaving Root unable to satisfy the
	 * RC-3/I5 governance gate ("Fresh verification is required to govern a
	 * System Admin account") no matter how recently they signed in.
	 */
	it('issues the step-up cookie and redirects on successful TOTP verification', async () => {
		const { supabase, verify } = makeSupabase();

		await expect(
			actions.verify(makeContext(supabase, { code: '123456', factorId: FACTOR_ID }) as never)
		).rejects.toMatchObject({ status: 303, location: '/dashboard' });

		expect(verify).toHaveBeenCalledWith({
			factorId: FACTOR_ID,
			challengeId: 'challenge-1',
			code: '123456'
		});
		expect(mockedIssueStepUpCookie).toHaveBeenCalledWith('user-1', {}, false);
		expect(mockedRecordSuccessfulLogin).toHaveBeenCalledWith(
			expect.objectContaining({
				actorId: 'user-1',
				actorEmail: 'root@example.com',
				ipAddress: '127.0.0.1',
				details: expect.stringContaining('2FA Verified'),
				siteUrl: 'http://localhost'
			})
		);
	});

	it('marks the cookie secure when the request is served over https', async () => {
		const { supabase } = makeSupabase();

		const context = makeContext(supabase, { code: '123456', factorId: FACTOR_ID });
		context.url = new URL('https://dmvault.example/login/verify-2fa');

		await expect(actions.verify(context as never)).rejects.toMatchObject({ status: 303 });

		expect(mockedIssueStepUpCookie).toHaveBeenCalledWith('user-1', {}, true);
	});
});
