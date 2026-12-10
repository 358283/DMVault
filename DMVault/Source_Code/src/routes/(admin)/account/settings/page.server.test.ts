import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

const { insertAuditLogMock } = vi.hoisted(() => ({
	insertAuditLogMock: vi.fn()
}));

vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
vi.mock('$lib/server/queries/account', () => ({
	enrichSessions: vi.fn(),
	fetchMyActivity: vi.fn(),
	fetchMySessions: vi.fn(),
	getSessionIdFromJwt: vi.fn()
}));
vi.mock('$lib/server/supabase/server', () => ({ createEphemeralClient: vi.fn() }));

const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';

function makeSupabase() {
	const single = vi.fn().mockResolvedValue({
		data: { first_name: 'Grace', middle_name: null, last_name: 'Hopper', contact_number: null },
		error: null
	});
	const select = vi.fn(() => ({ eq: vi.fn(() => ({ single })) }));
	const update = vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) }));
	const from = vi.fn(() => ({ select, update }));
	const schema = vi.fn(() => ({ from }));
	return { supabase: { schema } };
}

function makeContext(supabase: unknown, formData: FormData) {
	return {
		request: { formData: async () => formData },
		locals: {
			supabase,
			safeGetSession: async () => ({
				session: { user: { id: USER_ID, email: 'admin@example.com' } }
			})
		},
		getClientAddress: () => '127.0.0.1'
	};
}

function profileForm(fields: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(fields)) fd.set(key, value);
	return fd;
}

const VALID = {
	first_name: 'Jane',
	last_name: 'Doe',
	middle_name: '',
	contact_number: '+63 917 555 0101'
};

beforeEach(() => {
	vi.clearAllMocks();
});

describe('updateProfile action — input-injection guard', () => {
	it('rejects markup in a name field and audits the attempt', async () => {
		const { supabase } = makeSupabase();

		const result = (await actions.updateProfile(
			makeContext(
				supabase,
				profileForm({ ...VALID, first_name: '<script>alert(1)</script>' })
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

	it('rejects markup in middle_name and audits the attempt', async () => {
		const { supabase } = makeSupabase();

		const result = (await actions.updateProfile(
			makeContext(
				supabase,
				profileForm({ ...VALID, middle_name: '<img src=x onerror=alert(1)>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('middle_name')
			})
		);
	});

	it('proceeds past the guard and audits the edit for clean input', async () => {
		const { supabase } = makeSupabase();

		await actions.updateProfile(makeContext(supabase, profileForm(VALID)) as never);

		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Edited Account' })
		);
		expect(insertAuditLogMock).not.toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Input Injection Attempt' })
		);
	});
});
