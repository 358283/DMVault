import { insertAuditLog } from '$lib/server/services/audit';
import { issueStepUpCookie } from '$lib/server/services/step-up';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

vi.mock('$lib/server/services/audit', () => ({
	insertAuditLog: vi.fn()
}));
vi.mock('$lib/server/services/step-up', () => ({
	issueStepUpCookie: vi.fn()
}));

const mockedInsertAuditLog = vi.mocked(insertAuditLog);
const mockedIssueStepUpCookie = vi.mocked(issueStepUpCookie);

beforeEach(() => {
	vi.clearAllMocks();
});

const SESSION = { user: { id: 'user-1', email: 'root@example.com' } };
const safeGetSession = vi.fn().mockResolvedValue({ session: SESSION });
const FACTOR_ID = '11111111-1111-4111-8111-111111111111';

function makeSupabase({ verifyError = null as { message: string } | null } = {}) {
	const challenge = vi.fn().mockResolvedValue({ data: { id: 'challenge-1' }, error: null });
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

	return { supabase: { auth, schema }, verify };
}

function makeContext(supabase: unknown, body: Record<string, string>) {
	return {
		request: new Request('http://localhost/login/setup-2fa', {
			method: 'POST',
			body: new URLSearchParams(body)
		}),
		locals: { supabase, safeGetSession },
		url: new URL('http://localhost/login/setup-2fa'),
		cookies: {},
		getClientAddress: () => '::1'
	};
}

describe('setup-2fa authenticate action', () => {
	it('rejects a non-digit code before creating a challenge', async () => {
		const { supabase } = makeSupabase();

		const result = await actions.verify(
			makeContext(supabase, { code: 'abcdef', factorId: FACTOR_ID }) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(mockedIssueStepUpCookie).not.toHaveBeenCalled();
	});

	it('rejects a non-UUID factorId before creating a challenge', async () => {
		const { supabase } = makeSupabase();

		const result = await actions.verify(
			makeContext(supabase, { code: '123456', factorId: 'factor-1' }) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(mockedIssueStepUpCookie).not.toHaveBeenCalled();
	});

	it('does not issue a step-up cookie when enrolment verification fails', async () => {
		const { supabase } = makeSupabase({ verifyError: { message: 'invalid' } });

		const result = await actions.verify(
			makeContext(supabase, { code: '123456', factorId: FACTOR_ID }) as never
		);

		expect(result).toMatchObject({ status: 400 });
		expect(mockedIssueStepUpCookie).not.toHaveBeenCalled();
	});

	it('issues a fresh step-up cookie when the first factor enrolment is verified', async () => {
		const { supabase } = makeSupabase();

		await expect(
			actions.verify(makeContext(supabase, { code: '123456', factorId: FACTOR_ID }) as never)
		).rejects.toMatchObject({ status: 303, location: '/dashboard' });

		expect(mockedIssueStepUpCookie).toHaveBeenCalledWith('user-1', {}, false);
		expect(mockedInsertAuditLog).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ eventType: 'Enabled 2FA' })
		);
	});
});
