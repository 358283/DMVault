import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './+server';

const ENDPOINT = 'https://dmvault.test/api/csp-report';

function reportRequest(body: string, contentType = 'application/csp-report'): Request {
	return new Request(ENDPOINT, {
		method: 'POST',
		headers: { 'content-type': contentType },
		body
	});
}

describe('csp report endpoint', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('accepts a legacy CSP report and strips query strings from logs', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const response = await POST({
			request: reportRequest(
				JSON.stringify({
					'csp-report': {
						'document-uri': 'https://dmvault.test/auth/callback?code=secret-code',
						'blocked-uri': 'inline',
						'effective-directive': 'script-src-elem'
					}
				})
			)
		} as never);

		expect(response.status).toBe(204);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0][0]).toBe('[csp-report]');
		expect(warn.mock.calls[0][1]).toContain('/auth/callback');
		expect(warn.mock.calls[0][1]).not.toContain('secret-code');
	});

	it('accepts a Reporting API array and ignores the media type parameters', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const response = await POST({
			request: reportRequest(
				JSON.stringify([
					{
						type: 'csp-violation',
						body: {
							documentURL: 'https://dmvault.test/dashboard',
							blockedURL: 'inline',
							effectiveDirective: 'script-src-elem'
						}
					}
				]),
				'application/reports+json; charset=utf-8'
			)
		} as never);

		expect(response.status).toBe(204);
	});

	it('rejects an unsupported content type', async () => {
		const response = await POST({
			request: reportRequest('{}', 'application/json')
		} as never);

		expect(response.status).toBe(415);
	});

	it('rejects an oversized body', async () => {
		const response = await POST({
			request: reportRequest(JSON.stringify({ payload: 'x'.repeat(9 * 1024) }))
		} as never);

		expect(response.status).toBe(413);
	});

	it('rejects invalid JSON', async () => {
		const response = await POST({
			request: reportRequest('not-json')
		} as never);

		expect(response.status).toBe(400);
	});
});
