import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

const { insertAuditLogMock } = vi.hoisted(() => ({
	insertAuditLogMock: vi.fn()
}));

vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
vi.mock('$lib/server/queries/applications', () => ({ fetchClientApplications: vi.fn() }));

const ADMIN_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const CLIENT_ID = 'c47ac10b-58cc-4372-a567-0e02b2c3d478';

const CURRENT = {
	client_id: CLIENT_ID,
	is_individual: true,
	first_name: 'John',
	last_name: 'Doe',
	middle_name: null,
	email: 'john@example.com',
	mobile_number: '+63 917 555 0101',
	nationality: 'Filipino',
	company_name: null,
	company_address: null,
	tin: null,
	business_style: null,
	registered_address: null,
	is_archived: false,
	archived_at: null,
	created_at: '2026-01-01T00:00:00.000Z',
	updated_at: '2026-01-01T00:00:00.000Z'
};

function makeSupabase(permissions: string[], current = CURRENT) {
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions') return Promise.resolve({ data: permissions });
		if (fn === 'get_my_profile') {
			return Promise.resolve({
				data: { first_name: 'Grace', middle_name: null, last_name: 'Hopper' }
			});
		}
		return Promise.resolve({ data: null });
	});
	const from = vi.fn(() => ({
		select: vi.fn(() => ({
			eq: vi.fn(() => ({
				single: vi.fn().mockResolvedValue({ data: current, error: null })
			}))
		})),
		update: vi.fn(() => ({
			eq: vi.fn(() => ({
				select: vi.fn().mockResolvedValue({
					data: [
						{
							client_id: CLIENT_ID,
							is_individual: current.is_individual,
							first_name: current.first_name,
							last_name: current.last_name,
							middle_name: current.middle_name,
							company_name: current.company_name
						}
					],
					error: null
				})
			}))
		}))
	}));
	const schema = vi.fn(() => ({ rpc, from }));
	return { supabase: { schema }, rpc, from };
}

function makeContext(supabase: unknown, formData: FormData) {
	return {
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

function formData(payload: unknown): FormData {
	const fd = new FormData();
	fd.set('client_id', CLIENT_ID);
	fd.set('payload', JSON.stringify(payload));
	return fd;
}

const VALID_PAYLOAD = {
	is_individual: true,
	first_name: 'Jane',
	last_name: 'Doe',
	middle_name: null,
	email: 'jane@example.com',
	mobile_number: '+63 917 555 0101',
	nationality: 'Filipino',
	company_name: null,
	company_address: null,
	tin: null,
	business_style: null,
	registered_address: null
};

beforeEach(() => {
	vi.clearAllMocks();
});

describe('saveClient action — input-injection guard', () => {
	it('rejects markup in a name field and audits the attempt', async () => {
		const { supabase } = makeSupabase(['clients.edit']);

		const result = (await actions.saveClient(
			makeContext(
				supabase,
				formData({ ...VALID_PAYLOAD, first_name: '<script>alert(1)</script>' })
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

	it('rejects markup in an address field and audits the attempt', async () => {
		const { supabase } = makeSupabase(['clients.edit']);

		const result = (await actions.saveClient(
			makeContext(
				supabase,
				formData({ ...VALID_PAYLOAD, company_address: '<img src=x onerror=alert(1)>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('company_address')
			})
		);
	});

	it('proceeds past the guard and audits the edit for clean input', async () => {
		const { supabase } = makeSupabase(['clients.edit']);

		await actions.saveClient(makeContext(supabase, formData(VALID_PAYLOAD)) as never);

		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Edited Client' })
		);
		expect(insertAuditLogMock).not.toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Input Injection Attempt' })
		);
	});
});
