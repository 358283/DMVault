import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server';

const { insertAuditLogMock } = vi.hoisted(() => ({
	insertAuditLogMock: vi.fn()
}));

vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));

const ADMIN_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const APP_ID = 'b47ac10b-58cc-4372-a567-0e02b2c3d479';

function makeSupabase(permissions: string[], target: Record<string, unknown> | null = null) {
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
				maybeSingle: vi.fn().mockResolvedValue({ data: target, error: null })
			}))
		})),
		update: vi.fn(() => ({
			eq: vi.fn().mockResolvedValue({ data: null, error: null })
		})),
		insert: vi.fn().mockResolvedValue({ data: null, error: null })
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

function formData(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) fd.set(key, value);
	return fd;
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe('saveRemarks action — input-injection guard', () => {
	it('rejects markup in remarks and audits the attempt', async () => {
		const { supabase } = makeSupabase(['applications.edit']);

		const result = (await actions.saveRemarks(
			makeContext(
				supabase,
				formData({ application_id: APP_ID, remarks: '<script>alert(1)</script>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				severityLevel: 'warning',
				details: expect.stringContaining('remarks')
			})
		);
	});

	it('proceeds past the guard for clean remarks', async () => {
		const { supabase, from } = makeSupabase(['applications.edit'], {
			remarks: 'previous',
			title_of_invention: 'Widget'
		});

		await actions.saveRemarks(
			makeContext(supabase, formData({ application_id: APP_ID, remarks: 'Clean notes' })) as never
		);

		expect(from).toHaveBeenCalledWith('ip_applications');
		expect(insertAuditLogMock).not.toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Input Injection Attempt' })
		);
	});
});

describe('addTask action — input-injection guard', () => {
	it('rejects markup in the title and audits the attempt', async () => {
		const { supabase } = makeSupabase(['applications.edit']);

		const result = (await actions.addTask(
			makeContext(
				supabase,
				formData({
					application_id: APP_ID,
					title: '<img src=x onerror=alert(1)>',
					description: '',
					assigned_to: '',
					due_date: ''
				})
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('title')
			})
		);
	});

	it('rejects markup in the description and audits the attempt', async () => {
		const { supabase } = makeSupabase(['applications.edit']);

		const result = (await actions.addTask(
			makeContext(
				supabase,
				formData({
					application_id: APP_ID,
					title: 'Legit task',
					description: '<svg onload=alert(1)>',
					assigned_to: '',
					due_date: ''
				})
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

	it('proceeds past the guard for clean input', async () => {
		const { supabase, from } = makeSupabase(['applications.edit'], {
			title_of_invention: 'Widget',
			team_assigned: null
		});

		await actions.addTask(
			makeContext(
				supabase,
				formData({
					application_id: APP_ID,
					title: 'Legit task',
					description: 'A normal description',
					assigned_to: '',
					due_date: '2026-08-17'
				})
			) as never
		);

		expect(from).toHaveBeenCalledWith('application_tasks');
		expect(insertAuditLogMock).not.toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Input Injection Attempt' })
		);
	});
});

function makeStatusSupabase(opts: {
	permissions?: string[];
	target?: Record<string, unknown> | null;
	fileRows?: Array<{
		file_id: string;
		application_id: string;
		file_name: string;
		category: string;
	}>;
}) {
	const permissions = opts.permissions ?? ['applications.edit'];
	const target = opts.target ?? null;
	const fileRows = opts.fileRows ?? [];
	const updateEq = vi.fn().mockResolvedValue({ data: null, error: null });
	const updateFn = vi.fn(() => ({ eq: updateEq }));

	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions') return Promise.resolve({ data: permissions });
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
					in: vi.fn().mockResolvedValue({ data: fileRows, error: null })
				}))
			};
		}
		return {
			select: vi.fn(() => ({
				eq: vi.fn(() => ({
					maybeSingle: vi.fn().mockResolvedValue({ data: target, error: null })
				}))
			})),
			update: updateFn
		};
	});

	const schema = vi.fn(() => ({ rpc, from }));
	return { supabase: { schema }, updateFn, updateEq };
}

describe('updateStatus action — required supporting documents', () => {
	it('returns 422 when moving a Patent forward to Filing without required documents', async () => {
		const { supabase, updateFn } = makeStatusSupabase({
			target: {
				application_id: APP_ID,
				title_of_invention: 'Solar Purifier',
				status: 'Client Intake',
				type_of_invention: { id: 1, name: 'Patent' }
			},
			fileRows: []
		});

		const result = (await actions.updateStatus(
			makeContext(supabase, formData({ application_id: APP_ID, status: 'Filing' })) as never
		)) as unknown as { status: number; data: { formError: string; missingDocuments: string[] } };

		expect(result.status).toBe(422);
		expect(result.data.formError).toContain('Missing required supporting document');
		expect(result.data.missingDocuments).toHaveLength(3);
		expect(updateFn).not.toHaveBeenCalled();
		expect(insertAuditLogMock).not.toHaveBeenCalled();
	});

	it('succeeds when existing vault files satisfy all required categories', async () => {
		const { supabase, updateFn } = makeStatusSupabase({
			target: {
				application_id: APP_ID,
				title_of_invention: 'Solar Purifier',
				status: 'Drafting',
				type_of_invention: { id: 1, name: 'Patent' }
			},
			fileRows: [
				{
					file_id: '11111111-1111-4111-8111-111111111111',
					application_id: APP_ID,
					file_name: 'spec.pdf',
					category: 'Specification'
				},
				{
					file_id: '22222222-2222-4222-8222-222222222222',
					application_id: APP_ID,
					file_name: 'claims.pdf',
					category: 'Claims'
				},
				{
					file_id: '33333333-3333-4333-8333-333333333333',
					application_id: APP_ID,
					file_name: 'receipt.pdf',
					category: 'Formality'
				}
			]
		});

		const result = (await actions.updateStatus(
			makeContext(
				supabase,
				formData({ application_id: APP_ID, status: 'Filing', uploaded_count: '2' })
			) as never
		)) as { success: boolean; message: string };

		expect(result.success).toBe(true);
		expect(updateFn).toHaveBeenCalledWith({ status: 'Filing' });
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Updated Status',
				details: expect.stringContaining('2 supporting documents attached'),
				changes: { status: { old: 'Drafting', new: 'Filing' } }
			})
		);
	});

	it('allows backward transitions without requiring supporting documents', async () => {
		const { supabase, updateFn } = makeStatusSupabase({
			target: {
				application_id: APP_ID,
				title_of_invention: 'Solar Purifier',
				status: 'Examination',
				type_of_invention: { id: 1, name: 'Patent' }
			},
			fileRows: []
		});

		const result = (await actions.updateStatus(
			makeContext(supabase, formData({ application_id: APP_ID, status: 'Drafting' })) as never
		)) as { success: boolean };

		expect(result.success).toBe(true);
		expect(updateFn).toHaveBeenCalledWith({ status: 'Drafting' });
	});

	it('allows forward transitions to zero-requirement stages without uploads', async () => {
		const { supabase, updateFn } = makeStatusSupabase({
			target: {
				application_id: APP_ID,
				title_of_invention: 'Software Source',
				status: 'Examination',
				type_of_invention: { id: 5, name: 'Copyright' }
			},
			fileRows: []
		});

		const result = (await actions.updateStatus(
			makeContext(supabase, formData({ application_id: APP_ID, status: 'Publication' })) as never
		)) as { success: boolean };

		expect(result.success).toBe(true);
		expect(updateFn).toHaveBeenCalledWith({ status: 'Publication' });
	});
});
