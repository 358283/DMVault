import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

const { insertAuditLogMock, fetchTeamRolesMock } = vi.hoisted(() => ({
	insertAuditLogMock: vi.fn(),
	fetchTeamRolesMock: vi.fn()
}));

vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
vi.mock('$lib/server/queries/applications', () => ({
	fetchApplicationById: vi.fn(),
	fetchInventionTypes: vi.fn(),
	fetchOfficeActions: vi.fn(),
	fetchProtectionStatuses: vi.fn(),
	fetchTeamRoles: fetchTeamRolesMock
}));

const ADMIN_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const APP_ID = 'b47ac10b-58cc-4372-a567-0e02b2c3d479';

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
	const from = vi.fn(() => ({
		update: vi.fn(() => ({
			eq: vi.fn(() => ({
				select: vi.fn().mockResolvedValue({
					data: [{ application_id: APP_ID, title_of_invention: 'Widget' }],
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
	fd.set('application_id', APP_ID);
	fd.set('payload', JSON.stringify(payload));
	return fd;
}

const VALID_PAYLOAD = {
	application_number: '1-2026-000101',
	title_of_invention: 'Portable Water Purification Device',
	type_of_invention_id: 1,
	pre_protection_status_id: null,
	type_of_office_action_id: null,
	team_assigned: null,
	inventor_names: ['Juan M. Dela Cruz'],
	contact_details: ['juan.delacruz@example.com'],
	filling_date: '2026-03-02',
	deadline: null,
	mailing_date: null,
	publication_date: null,
	ipophil_link: null,
	fees: 18500,
	remarks: null
};

beforeEach(() => {
	vi.clearAllMocks();
	fetchTeamRolesMock.mockResolvedValue(['Patent Team']);
});

describe('saveApplication action — input-injection guard', () => {
	it('rejects markup in the title and audits the attempt', async () => {
		const { supabase } = makeSupabase(['applications.edit']);

		const result = (await actions.saveApplication(
			makeContext(
				supabase,
				formData({ ...VALID_PAYLOAD, title_of_invention: '<script>alert(1)</script>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				severityLevel: 'warning',
				details: expect.stringContaining('title_of_invention')
			})
		);
	});

	it('rejects markup in remarks and audits the attempt', async () => {
		const { supabase } = makeSupabase(['applications.edit']);

		const result = (await actions.saveApplication(
			makeContext(
				supabase,
				formData({ ...VALID_PAYLOAD, remarks: '<img src=x onerror=alert(1)>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('remarks')
			})
		);
	});

	it('rejects markup inside array fields and audits the attempt', async () => {
		const { supabase } = makeSupabase(['applications.edit']);

		const result = (await actions.saveApplication(
			makeContext(
				supabase,
				formData({ ...VALID_PAYLOAD, inventor_names: ['<svg onload=alert(1)>'] })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('inventor_names[0]')
			})
		);
	});

	it('proceeds past the guard for clean input', async () => {
		const { supabase } = makeSupabase(['applications.edit']);
		fetchTeamRolesMock.mockResolvedValue(['Patent Team']);

		const result = (await actions.saveApplication(
			makeContext(supabase, formData({ ...VALID_PAYLOAD, team_assigned: 'Evil Team' })) as never
		)) as { status: number; data?: { saveError?: string } };

		// Execution reached the team-role check (past the injection guard).
		expect(result.status).toBe(400);
		expect(result.data?.saveError).toBe('Invalid team assignment.');
		expect(insertAuditLogMock).not.toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Input Injection Attempt' })
		);
	});
});

function makeDetailStatusSupabase(opts: {
	target?: Record<string, unknown> | null;
	fileRows?: Array<{
		file_id: string;
		application_id: string;
		file_name: string;
		category: string;
	}>;
}) {
	const updateEq = vi.fn().mockResolvedValue({ data: null, error: null });
	const updateFn = vi.fn(() => ({ eq: updateEq }));

	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions') return Promise.resolve({ data: ['applications.edit'] });
		if (fn === 'get_my_profile') {
			return Promise.resolve({
				data: { first_name: 'Grace', middle_name: null, last_name: 'Hopper' }
			});
		}
		return Promise.resolve({ data: null });
	});

	const from = vi.fn((table: string) => {
		if (table === 'file_metadata') {
			return {
				select: vi.fn(() => ({
					in: vi.fn().mockResolvedValue({ data: opts.fileRows ?? [], error: null })
				}))
			};
		}
		return {
			select: vi.fn(() => ({
				eq: vi.fn(() => ({
					maybeSingle: vi.fn().mockResolvedValue({ data: opts.target ?? null, error: null })
				}))
			})),
			update: updateFn
		};
	});

	return { supabase: { schema: vi.fn(() => ({ rpc, from })) }, updateFn };
}

describe('updateStatus action on application detail page', () => {
	it('returns 422 when required documents are missing on forward move', async () => {
		const { supabase, updateFn } = makeDetailStatusSupabase({
			target: {
				application_id: APP_ID,
				title_of_invention: 'Brand Logo',
				status: 'Drafting',
				type_of_invention: { id: 4, name: 'Trademark' }
			},
			fileRows: []
		});

		const fd = new FormData();
		fd.set('application_id', APP_ID);
		fd.set('status', 'Filing');

		const result = (await actions.updateStatus(makeContext(supabase, fd) as never)) as unknown as {
			status: number;
			data: { missingDocuments: string[] };
		};

		expect(result.status).toBe(422);
		expect(result.data.missingDocuments).toHaveLength(2);
		expect(updateFn).not.toHaveBeenCalled();
	});

	it('updates status when required Trademark Filing documents exist in vault', async () => {
		const { supabase, updateFn } = makeDetailStatusSupabase({
			target: {
				application_id: APP_ID,
				title_of_invention: 'Brand Logo',
				status: 'Drafting',
				type_of_invention: { id: 4, name: 'Trademark' }
			},
			fileRows: [
				{
					file_id: '11111111-1111-4111-8111-111111111111',
					application_id: APP_ID,
					file_name: 'logo.png',
					category: 'Drawings'
				},
				{
					file_id: '22222222-2222-4222-8222-222222222222',
					application_id: APP_ID,
					file_name: 'tm-receipt.pdf',
					category: 'Formality'
				}
			]
		});

		const fd = new FormData();
		fd.set('application_id', APP_ID);
		fd.set('status', 'Filing');

		const result = (await actions.updateStatus(makeContext(supabase, fd) as never)) as {
			success: boolean;
		};

		expect(result.success).toBe(true);
		expect(updateFn).toHaveBeenCalledWith({ status: 'Filing' });
	});
});
