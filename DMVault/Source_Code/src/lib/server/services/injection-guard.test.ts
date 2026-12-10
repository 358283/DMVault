import { createServiceClient } from '$lib/server/supabase/admin';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { insertThrottledInjectionAudit } from './audit';
import { auditEmailInjectionAttempt } from './injection-guard';

vi.mock('./audit', () => ({
	insertThrottledInjectionAudit: vi.fn()
}));
vi.mock('$lib/server/supabase/admin', () => ({
	createServiceClient: vi.fn()
}));

const mockedInsertThrottledInjectionAudit = vi.mocked(insertThrottledInjectionAudit);
const mockedCreateServiceClient = vi.mocked(createServiceClient);

const SERVICE_CLIENT = { schema: vi.fn() };

beforeEach(() => {
	vi.clearAllMocks();
	mockedCreateServiceClient.mockReturnValue(SERVICE_CLIENT as never);
	mockedInsertThrottledInjectionAudit.mockResolvedValue(true);
});

const makeRequest = (email: string) =>
	new Request('http://localhost/login', {
		method: 'POST',
		body: new URLSearchParams({ email, password: 'correct horse battery staple' })
	});

describe('auditEmailInjectionAttempt', () => {
	it('does nothing for a clean email', async () => {
		await auditEmailInjectionAttempt(makeRequest('user@example.com'), '127.0.0.1');

		expect(mockedCreateServiceClient).not.toHaveBeenCalled();
		expect(mockedInsertThrottledInjectionAudit).not.toHaveBeenCalled();
	});

	it('audits raw markup that the email schema would reject', async () => {
		await auditEmailInjectionAttempt(
			makeRequest('<script>alert(1)</script>@example.com'),
			'127.0.0.1'
		);

		expect(mockedCreateServiceClient).toHaveBeenCalledTimes(1);
		expect(mockedInsertThrottledInjectionAudit).toHaveBeenCalledWith(SERVICE_CLIENT, {
			ipAddress: '127.0.0.1',
			field: 'email',
			kind: 'html-tag',
			snippet: '<script>alert(1)</script>@example.com'
		});
	});

	it('ignores non-form bodies without throwing', async () => {
		const request = new Request('http://localhost/login', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ email: '<script>alert(1)</script>@example.com' })
		});

		await expect(auditEmailInjectionAttempt(request, '127.0.0.1')).resolves.toBeUndefined();
		expect(mockedInsertThrottledInjectionAudit).not.toHaveBeenCalled();
	});

	it('swallows audit failures so the rejection path never breaks', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		mockedInsertThrottledInjectionAudit.mockRejectedValue(new Error('transport down'));

		await expect(
			auditEmailInjectionAttempt(makeRequest('<script>@example.com'), '127.0.0.1')
		).resolves.toBeUndefined();

		expect(error).toHaveBeenCalledWith('Failed to audit injection attempt:', expect.any(Error));
		error.mockRestore();
	});
});
