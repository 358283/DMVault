import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

const { insertAuditLogMock, fetchUserAccessMock } = vi.hoisted(() => ({
	insertAuditLogMock: vi.fn(),
	fetchUserAccessMock: vi.fn()
}));

vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
vi.mock('$lib/server/queries/users', () => ({
	fetchUserAccess: fetchUserAccessMock,
	fetchAccessRoles: vi.fn(),
	fetchPermissionCatalog: vi.fn(),
	fetchUsers: vi.fn()
}));

const ADMIN_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const USER_ID = 'c47ac10b-58cc-4372-a567-0e02b2c3d478';

const TARGET = {
	user_id: USER_ID,
	role: 'Case Manager',
	first_name: 'John',
	last_name: 'Doe',
	override_ids: []
};

function makeSupabase(permissions: string[]) {
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions') return Promise.resolve({ data: permissions });
		if (fn === 'get_my_profile') {
			return Promise.resolve({
				data: { first_name: 'Grace', middle_name: null, last_name: 'Hopper' }
			});
		}
		return Promise.resolve({ data: null });
	});
	const schema = vi.fn(() => ({ rpc }));
	return { supabase: { schema }, rpc };
}

function makeContext(supabase: unknown, formData: FormData, params?: { id: string }) {
	return {
		params,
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

function formData(fields: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(fields)) fd.set(key, value);
	return fd;
}

beforeEach(() => {
	vi.clearAllMocks();
	fetchUserAccessMock.mockResolvedValue(TARGET);
});

describe('permissions actions — input-injection guard', () => {
	it('createRole rejects markup in the role name and audits the attempt', async () => {
		const { supabase } = makeSupabase(['permissions.manage']);
		const result = (await actions.createRole(
			makeContext(
				supabase,
				formData({ name: '<script>alert(1)</script>', description: '' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				severityLevel: 'warning',
				details: expect.stringContaining('name')
			})
		);
	});

	it('createRole rejects markup in the description and audits the attempt', async () => {
		const { supabase } = makeSupabase(['permissions.manage']);
		const result = (await actions.createRole(
			makeContext(
				supabase,
				formData({ name: 'Legal Assistant', description: '<img src=x onerror=alert(1)>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('description')
			})
		);
	});

	it('saveOverrides rejects markup in the review note and audits the attempt', async () => {
		const { supabase } = makeSupabase(['permissions.manage']);
		const result = (await actions.saveOverrides(
			makeContext(
				supabase,
				formData({
					payload: JSON.stringify({ permission_ids: [], note: '<script>alert(1)</script>' })
				}),
				{ id: USER_ID }
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('note')
			})
		);
	});
});
