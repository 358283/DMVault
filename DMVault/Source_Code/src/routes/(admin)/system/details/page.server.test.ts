import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { actions } from './+page.server';

const { insertAuditLogMock } = vi.hoisted(() => ({ insertAuditLogMock: vi.fn() }));

vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
vi.mock('$lib/server/queries/settings', () => ({
	fetchCompanySettings: vi.fn(),
	fetchCompanySettingsHistory: vi.fn()
}));

/** The shape supabase-js produces for a failed fetch (undici timeout). */
const TRANSPORT_ERROR = {
	message: 'TypeError: fetch failed',
	details: 'ConnectTimeoutError: Connect Timeout Error',
	hint: '',
	code: ''
};

const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';

function makeSupabase(permissions: string[] | null, error: unknown = null) {
	const rpc = vi.fn().mockResolvedValue({ data: permissions, error });
	return { schema: vi.fn().mockReturnValue({ rpc }) } as unknown as SupabaseClient;
}

function makeEvent(supabase: unknown, formData = new FormData()) {
	return {
		request: { formData: async () => formData },
		locals: {
			supabase,
			safeGetSession: async () => ({ session: { user: { id: USER_ID, email: 'a@dmv.test' } } })
		},
		getClientAddress: () => '127.0.0.1'
	};
}

// A transport failure while resolving `api.get_my_permissions()` must never be
// reported as 403 — that reads as an authorization verdict and hides the real
// cause. 503 is honest and retryable.
describe('system/details updateSettings action — permission verification (503 ≠ 403)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('403 when the check verified a denial', async () => {
		const result = (await actions.updateSettings(
			makeEvent(makeSupabase(['system.details'])) as never
		)) as { status: number };

		expect(result.status).toBe(403);
		expect(insertAuditLogMock).not.toHaveBeenCalled();
	});

	it('503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const result = (await actions.updateSettings(
			makeEvent(makeSupabase(null, TRANSPORT_ERROR)) as never
		)) as { status: number; data: { message: string } };

		expect(result.status).toBe(503);
		expect(result.data.message).toContain('Could not verify your permissions');
		expect(insertAuditLogMock).not.toHaveBeenCalled();
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
	});
});
