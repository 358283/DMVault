import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions, load } from './+page.server';

const {
	superValidateMock,
	messageMock,
	insertAuditLogMock,
	fetchRolesMock,
	inviteUserByEmailMock
} = vi.hoisted(() => ({
	superValidateMock: vi.fn(),
	messageMock: vi.fn(),
	insertAuditLogMock: vi.fn(),
	fetchRolesMock: vi.fn(),
	inviteUserByEmailMock: vi.fn()
}));

vi.mock('sveltekit-superforms', () => ({
	superValidate: superValidateMock,
	message: messageMock
}));

vi.mock('sveltekit-superforms/adapters', () => ({
	zod4: (schema: unknown) => schema
}));

vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
vi.mock('$lib/server/queries/users', () => ({ fetchRolesWithPermissions: fetchRolesMock }));
vi.mock('$lib/server/supabase/admin', () => ({
	createServiceClient: () => ({
		auth: { admin: { inviteUserByEmail: inviteUserByEmailMock } },
		schema: vi.fn(() => ({
			from: vi.fn(() => ({
				update: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) }))
			}))
		}))
	})
}));

const ADMIN_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const ROLES = [{ name: 'Encoder', description: null, is_system: false, permissions: [] }];

const makeForm = (data: Record<string, string>) => ({ valid: true, data });

const makeSupabase = (
	permissions: string[] | null = ['users.create'],
	permissionsError: unknown = null
) => {
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions')
			return Promise.resolve({ data: permissions, error: permissionsError });
		if (fn === 'get_my_profile') {
			return Promise.resolve({
				data: {
					first_name: 'Grace',
					middle_name: null,
					last_name: 'Hopper',
					role: 'System Admin'
				}
			});
		}
		return Promise.resolve({ data: null });
	});
	const schema = vi.fn(() => ({ rpc }));
	return { supabase: { schema }, rpc };
};

const makeContext = (supabase: unknown, { session = true } = {}) => ({
	request: new Request('http://localhost/users/add', {
		method: 'POST',
		body: new URLSearchParams()
	}),
	url: new URL('http://localhost/users/add'),
	locals: {
		supabase,
		safeGetSession: async () => ({
			session: session ? { user: { id: ADMIN_ID, email: 'admin@example.com' } } : null
		})
	},
	getClientAddress: () => '127.0.0.1'
});

beforeEach(() => {
	vi.clearAllMocks();
	messageMock.mockImplementation((form: unknown, text: string, opts?: { status?: number }) => ({
		form,
		message: text,
		status: opts?.status ?? 200
	}));
	fetchRolesMock.mockResolvedValue(ROLES);
});

describe('inviteUser action — input-injection guard', () => {
	it('rejects markup in a free-text field and audits the attempt', async () => {
		const { supabase } = makeSupabase();
		superValidateMock.mockResolvedValue(
			makeForm({
				first_name: 'Jane',
				middle_name: '',
				last_name: 'Doe',
				email: 'jane@dmv.ph',
				contact_number: '',
				address: '<script>alert(1)</script>',
				role: 'Encoder'
			})
		);

		const result = (await actions.inviteUser(makeContext(supabase) as never)) as {
			status: number;
		};

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				severityLevel: 'warning',
				details: expect.stringContaining('address')
			})
		);
		expect(inviteUserByEmailMock).not.toHaveBeenCalled();
	});

	it('proceeds with the invite when all fields are clean', async () => {
		const { supabase } = makeSupabase();
		superValidateMock.mockResolvedValue(
			makeForm({
				first_name: 'Jane',
				middle_name: '',
				last_name: 'Doe',
				email: 'jane@dmv.ph',
				contact_number: '',
				address: '123 Main St',
				role: 'Encoder'
			})
		);
		inviteUserByEmailMock.mockResolvedValue({
			data: { user: { id: 'b47ac10b-58cc-4372-a567-0e02b2c3d401' } },
			error: null
		});

		const result = (await actions.inviteUser(makeContext(supabase) as never)) as {
			status: number;
		};

		expect(result.status).toBe(200);
		expect(inviteUserByEmailMock).toHaveBeenCalledWith('jane@dmv.ph', {
			redirectTo: 'http://localhost/auth/callback'
		});
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Added Account' })
		);
	});
});

// A transport failure while resolving `api.get_my_permissions()` must never be
// reported as 403 — that reads as an authorization verdict and hides the real
// cause. 503 is honest and retryable.
describe('users/add — permission verification (503 ≠ 403)', () => {
	const TRANSPORT_ERROR = {
		message: 'TypeError: fetch failed',
		details: 'ConnectTimeoutError: Connect Timeout Error',
		hint: '',
		code: ''
	};

	it('load: 403 when the check verified a denial', async () => {
		const { supabase } = makeSupabase(['files.view']);

		await expect(load({ locals: { supabase } } as never)).rejects.toMatchObject({ status: 403 });
	});

	it('load: 503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase(null, TRANSPORT_ERROR);

		await expect(load({ locals: { supabase } } as never)).rejects.toMatchObject({ status: 503 });
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
		errorSpy.mockRestore();
	});

	it('inviteUser: 403 when the check verified a denial', async () => {
		const { supabase } = makeSupabase(['files.view']);

		const result = (await actions.inviteUser(makeContext(supabase) as never)) as { status: number };

		expect(result.status).toBe(403);
	});

	it('inviteUser: 503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase(null, TRANSPORT_ERROR);

		const result = (await actions.inviteUser(makeContext(supabase) as never)) as {
			status: number;
			data: { error: string };
		};

		expect(result.status).toBe(503);
		expect(result.data.error).toContain('Could not verify your permissions');
		expect(inviteUserByEmailMock).not.toHaveBeenCalled();
		errorSpy.mockRestore();
	});
});
