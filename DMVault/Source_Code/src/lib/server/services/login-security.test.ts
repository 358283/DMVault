import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { insertAuditLog } from './audit';
import { sendNewIpLoginEmail } from './email';
import { recordSuccessfulLogin, NEW_IP_LOGIN_NOTIFICATION_TITLE } from './login-security';
import { insertNotificationBatch } from './notifications';

vi.mock('./audit', () => ({
	insertAuditLog: vi.fn()
}));
vi.mock('./email', () => ({
	sendNewIpLoginEmail: vi.fn()
}));
vi.mock('./notifications', () => ({
	insertNotificationBatch: vi.fn()
}));

const mockedInsertAuditLog = vi.mocked(insertAuditLog);
const mockedSendNewIpLoginEmail = vi.mocked(sendNewIpLoginEmail);
const mockedInsertNotificationBatch = vi.mocked(insertNotificationBatch);

const ACTOR_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PARAMS = {
	actorId: ACTOR_ID,
	actorName: 'Ada Lovelace',
	actorEmail: 'ada@example.com',
	ipAddress: '203.0.113.10',
	details: 'Ada Lovelace Logged In (2FA Verified)',
	siteUrl: 'https://dmv.example.com'
};

/** Minimal supabase-js stand-in for the most-recent-login read. */
function makeSupabase(result: { data?: unknown[]; error?: unknown } = {}) {
	const limit = vi.fn().mockResolvedValue({
		data: result.data ?? [],
		error: result.error ?? null
	});
	const order = vi.fn().mockReturnValue({ limit });
	const eqEvent = vi.fn().mockReturnValue({ order });
	const eqActor = vi.fn().mockReturnValue({ eq: eqEvent });
	const select = vi.fn().mockReturnValue({ eq: eqActor });
	const from = vi.fn().mockReturnValue({ select });
	const schema = vi.fn().mockReturnValue({ from });
	const supabase = { schema } as unknown as SupabaseClient;
	return { supabase, schema, from, select, eqActor, eqEvent, order, limit };
}

function makeParams(supabase: SupabaseClient, overrides: Record<string, unknown> = {}) {
	return { supabase, ...PARAMS, ...overrides };
}

beforeEach(() => {
	vi.clearAllMocks();
	mockedSendNewIpLoginEmail.mockResolvedValue({ success: true });
});

describe('recordSuccessfulLogin', () => {
	it('treats the first-ever login as a silent baseline', async () => {
		const { supabase } = makeSupabase({ data: [] });

		await recordSuccessfulLogin(makeParams(supabase));

		expect(mockedInsertAuditLog).toHaveBeenCalledTimes(1);
		expect(mockedInsertAuditLog).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				actorId: ACTOR_ID,
				details: PARAMS.details,
				severityLevel: 'notice',
				ipAddress: PARAMS.ipAddress,
				eventType: 'Logged In'
			})
		);
		expect(mockedInsertNotificationBatch).not.toHaveBeenCalled();
		expect(mockedSendNewIpLoginEmail).not.toHaveBeenCalled();
	});

	it('logs only the standard entry when the IP matches the most recent login', async () => {
		const { supabase } = makeSupabase({ data: [{ ip_address: PARAMS.ipAddress }] });

		await recordSuccessfulLogin(makeParams(supabase));

		expect(mockedInsertAuditLog).toHaveBeenCalledTimes(1);
		expect(mockedInsertNotificationBatch).not.toHaveBeenCalled();
		expect(mockedSendNewIpLoginEmail).not.toHaveBeenCalled();
	});

	it('audits a different IP and sends in-app plus email alerts', async () => {
		const { supabase } = makeSupabase({ data: [{ ip_address: '198.51.100.5' }] });

		await recordSuccessfulLogin(makeParams(supabase));

		expect(mockedInsertAuditLog).toHaveBeenCalledTimes(2);
		expect(mockedInsertAuditLog).toHaveBeenNthCalledWith(
			1,
			supabase,
			expect.objectContaining({ eventType: 'Logged In' })
		);
		expect(mockedInsertAuditLog).toHaveBeenNthCalledWith(
			2,
			supabase,
			expect.objectContaining({
				actorId: ACTOR_ID,
				details: expect.stringContaining('198.51.100.5'),
				changes: {
					'IP Address': { old: '198.51.100.5', new: PARAMS.ipAddress }
				},
				severityLevel: 'warning',
				ipAddress: PARAMS.ipAddress,
				eventType: 'Login From New IP'
			})
		);

		expect(mockedInsertNotificationBatch).toHaveBeenCalledWith(supabase, [ACTOR_ID], {
			actorId: ACTOR_ID,
			title: NEW_IP_LOGIN_NOTIFICATION_TITLE,
			message: expect.stringContaining(PARAMS.ipAddress),
			link: '/account/settings'
		});
		expect(mockedSendNewIpLoginEmail).toHaveBeenCalledWith({
			to: 'ada@example.com',
			recipientName: 'Ada Lovelace',
			ipAddress: PARAMS.ipAddress,
			previousIp: '198.51.100.5',
			siteUrl: 'https://dmv.example.com'
		});
	});

	it('fails open when the previous-IP lookup errors', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase({ error: new Error('transport down') });

		await expect(recordSuccessfulLogin(makeParams(supabase))).resolves.toBeUndefined();

		expect(mockedInsertAuditLog).toHaveBeenCalledTimes(1);
		expect(mockedInsertNotificationBatch).not.toHaveBeenCalled();
		expect(mockedSendNewIpLoginEmail).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalledWith('Failed to read the previous login IP:', expect.any(Error));
		error.mockRestore();
	});

	it('does not fail the login when the audit insert throws', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase({ data: [] });
		mockedInsertAuditLog.mockRejectedValueOnce(new Error('db down'));

		await expect(recordSuccessfulLogin(makeParams(supabase))).resolves.toBeUndefined();

		expect(error).toHaveBeenCalledWith('Failed to record the successful login:', expect.any(Error));
		error.mockRestore();
	});

	it('does not fail the login when the alert email rejects', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase({ data: [{ ip_address: '198.51.100.5' }] });
		mockedSendNewIpLoginEmail.mockRejectedValue(new Error('resend down'));

		await expect(recordSuccessfulLogin(makeParams(supabase))).resolves.toBeUndefined();

		expect(mockedInsertNotificationBatch).toHaveBeenCalledTimes(1);
		expect(error).toHaveBeenCalledWith(
			'Failed to send the new-IP login alert email:',
			expect.any(Error)
		);
		error.mockRestore();
	});

	it('skips email when the account has no address but still notifies in-app', async () => {
		const { supabase } = makeSupabase({ data: [{ ip_address: '198.51.100.5' }] });

		await recordSuccessfulLogin(makeParams(supabase, { actorEmail: null }));

		expect(mockedInsertNotificationBatch).toHaveBeenCalledTimes(1);
		expect(mockedSendNewIpLoginEmail).not.toHaveBeenCalled();
	});
});
