import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actions, load } from './+page.server';

const { insertAuditLogMock } = vi.hoisted(() => ({
	insertAuditLogMock: vi.fn()
}));

vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));

const ADMIN_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const VALID_UUID_1 = 'b47ac10b-58cc-4372-a567-0e02b2c3d479';
const VALID_UUID_2 = 'c47ac10b-58cc-4372-a567-0e02b2c3d479';

function makeSupabase(permissions: string[] | null, permissionsError: unknown = null) {
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions')
			return Promise.resolve({ data: permissions, error: permissionsError });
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
				maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
			}))
		})),
		insert: vi.fn(() => ({
			select: vi.fn(() => ({
				single: vi.fn().mockResolvedValue({ data: null, error: null })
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

function payloadFormData(payload: unknown): FormData {
	const fd = new FormData();
	fd.set('payload', JSON.stringify(payload));
	return fd;
}

/** The shape supabase-js produces for a failed fetch (undici timeout). */
const TRANSPORT_ERROR = {
	message: 'TypeError: fetch failed',
	details: 'ConnectTimeoutError: Connect Timeout Error',
	hint: '',
	code: ''
};

function validInvoicePayload() {
	return {
		client_id: VALID_UUID_1,
		application_id: VALID_UUID_2,
		invoice_number: 'SI-0001234',
		issue_date: '2026-08-03',
		due_date: '2026-08-17',
		notes: 'Net 14',
		line_items: [
			{
				description: 'Professional Fee: Patent Drafting',
				quantity: 1,
				unit_cost: 11200,
				line_type: 'professional_fee',
				is_vatable: true
			}
		]
	};
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe('createInvoice action — input-injection guard', () => {
	it('rejects markup in a free-text field and audits the attempt', async () => {
		const { supabase } = makeSupabase(['invoices.create']);

		const result = (await actions.createInvoice(
			makeContext(
				supabase,
				payloadFormData({ ...validInvoicePayload(), notes: '<script>alert(1)</script>' })
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				severityLevel: 'warning',
				details: expect.stringContaining('notes')
			})
		);
	});

	it('rejects markup in a line-item description', async () => {
		const { supabase } = makeSupabase(['invoices.create']);

		const result = (await actions.createInvoice(
			makeContext(
				supabase,
				payloadFormData({
					...validInvoicePayload(),
					line_items: [
						{
							description: 'Drafting <img src=x onerror=alert(1)>',
							quantity: 1,
							unit_cost: 100,
							line_type: 'professional_fee',
							is_vatable: true
						}
					]
				})
			) as never
		)) as { status: number };

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				details: expect.stringContaining('line_items[0].description')
			})
		);
	});

	it('proceeds past the guard for clean input', async () => {
		const { supabase, from } = makeSupabase(['invoices.create']);

		await actions.createInvoice(
			makeContext(supabase, payloadFormData(validInvoicePayload())) as never
		);

		// Clean input is not rejected: the action reaches the application
		// ownership check (downstream of the guard).
		expect(from).toHaveBeenCalledWith('ip_applications');
		expect(insertAuditLogMock).not.toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ eventType: 'Input Injection Attempt' })
		);
	});
});

describe('updateClientTin action — input-injection guard', () => {
	it('rejects markup in the TIN and audits the attempt', async () => {
		const { supabase } = makeSupabase(['clients.edit']);

		const fd = new FormData();
		fd.set('client_id', VALID_UUID_1);
		fd.set('tin', '<svg onload=alert(1)>');

		const result = (await actions.updateClientTin(makeContext(supabase, fd) as never)) as {
			status: number;
		};

		expect(result.status).toBe(400);
		expect(insertAuditLogMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({
				eventType: 'Input Injection Attempt',
				severityLevel: 'warning',
				details: expect.stringContaining('tin')
			})
		);
	});
});

// A transport failure while resolving `api.get_my_permissions()` must never be
// reported as 403 — that reads as an authorization verdict and hides the real
// cause. 503 is honest and retryable.
describe('invoices/new — permission verification (503 ≠ 403)', () => {
	const makeLoadContext = (supabase: unknown) => ({
		depends: vi.fn(),
		locals: {
			supabase,
			safeGetSession: async () => ({
				session: { user: { id: ADMIN_ID, email: 'admin@example.com' } }
			})
		}
	});

	it('load: 403 when the check verified a denial', async () => {
		const { supabase } = makeSupabase(['files.view']);

		await expect(load(makeLoadContext(supabase) as never)).rejects.toMatchObject({ status: 403 });
	});

	it('load: 503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase(null, TRANSPORT_ERROR);

		await expect(load(makeLoadContext(supabase) as never)).rejects.toMatchObject({ status: 503 });
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
		errorSpy.mockRestore();
	});

	it('createInvoice: 403 when the check verified a denial', async () => {
		const { supabase } = makeSupabase(['files.view']);

		const result = (await actions.createInvoice(
			makeContext(supabase, payloadFormData(validInvoicePayload())) as never
		)) as { status: number };

		expect(result.status).toBe(403);
	});

	it('createInvoice: 503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase(null, TRANSPORT_ERROR);

		const result = (await actions.createInvoice(
			makeContext(supabase, payloadFormData(validInvoicePayload())) as never
		)) as { status: number; data: { message: string } };

		expect(result.status).toBe(503);
		expect(result.data.message).toContain('Could not verify your permissions');
		errorSpy.mockRestore();
	});
});
