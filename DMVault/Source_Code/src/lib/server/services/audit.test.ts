import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { insertAuditLog, insertThrottledInjectionAudit } from './audit';

describe('insertAuditLog', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('inserts the mapped audit log payload with defaults', async () => {
		const insert = vi.fn().mockResolvedValue({ error: null });
		const from = vi.fn().mockReturnValue({ insert });
		const schema = vi.fn().mockReturnValue({ from });
		const supabase = { schema } as unknown as SupabaseClient;

		await insertAuditLog(supabase, {
			actorId: 'user-id',
			details: 'Changed settings',
			eventType: 'user.update'
		});

		expect(schema).toHaveBeenCalledWith('api');
		expect(from).toHaveBeenCalledWith('audit_logs');
		expect(insert).toHaveBeenCalledWith({
			actor_id: 'user-id',
			details: 'Changed settings',
			changes: null,
			severity_level: 'neutral',
			ip_address: null,
			event_type: 'user.update'
		});
	});

	it('preserves optional changes, severity, and IP address', async () => {
		const insert = vi.fn().mockResolvedValue({ error: null });
		const supabase = {
			schema: vi.fn().mockReturnValue({
				from: vi.fn().mockReturnValue({ insert })
			})
		} as unknown as SupabaseClient;
		const changes = { role: { old: 'user', new: 'admin' } };

		await insertAuditLog(supabase, {
			actorId: 'admin-id',
			details: 'Promoted user',
			changes,
			severityLevel: 'notice',
			ipAddress: '127.0.0.1',
			eventType: 'user.role.update'
		});

		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				changes,
				severity_level: 'notice',
				ip_address: '127.0.0.1'
			})
		);
	});

	it('logs database errors without throwing', async () => {
		const databaseError = new Error('database unavailable');
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const insert = vi.fn().mockResolvedValue({ error: databaseError });
		const supabase = {
			schema: vi.fn().mockReturnValue({
				from: vi.fn().mockReturnValue({ insert })
			})
		} as unknown as SupabaseClient;

		await expect(
			insertAuditLog(supabase, {
				actorId: 'user-id',
				details: 'Failed write',
				eventType: 'audit.test'
			})
		).resolves.toBeUndefined();
		expect(error).toHaveBeenCalledWith('Failed to insert audit log:', databaseError);
	});
});

/**
 * Builds a service client whose `audit_logs` chain serves both the throttle
 * SELECT (`select().eq().eq().gte().limit()`) and the audit INSERT.
 */
function makeThrottleClient(recentRows: unknown[] | null, queryError: unknown = null) {
	const insert = vi.fn().mockResolvedValue({ error: null });
	const limit = vi.fn().mockResolvedValue({ data: recentRows, error: queryError });
	const gte = vi.fn().mockReturnValue({ limit });
	const eqIp = vi.fn().mockReturnValue({ gte });
	const eqEvent = vi.fn().mockReturnValue({ eq: eqIp });
	const select = vi.fn().mockReturnValue({ eq: eqEvent });
	const from = vi.fn().mockReturnValue({ select, insert });
	const schema = vi.fn().mockReturnValue({ from });
	const supabase = { schema } as unknown as SupabaseClient;
	return { supabase, insert, select, eqEvent, eqIp, gte, limit };
}

describe('insertThrottledInjectionAudit', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('writes a NULL-actor warning entry on the first attempt', async () => {
		const { supabase, insert, eqEvent, eqIp, gte, limit } = makeThrottleClient(null);

		const audited = await insertThrottledInjectionAudit(supabase, {
			ipAddress: '127.0.0.1',
			field: 'email',
			kind: 'html-tag',
			snippet: '<script>alert(1)</script>'
		});

		expect(audited).toBe(true);
		expect(eqEvent).toHaveBeenCalledWith('event_type', 'Input Injection Attempt');
		expect(eqIp).toHaveBeenCalledWith('ip_address', '127.0.0.1');
		expect(gte).toHaveBeenCalledWith('timestamp', expect.any(String));
		expect(limit).toHaveBeenCalledWith(1);
		expect(insert).toHaveBeenCalledWith({
			actor_id: null,
			details:
				'Unknown account attempted input injection (html-tag) in "email": "<script>alert(1)</script>"',
			changes: null,
			severity_level: 'warning',
			ip_address: '127.0.0.1',
			event_type: 'Input Injection Attempt'
		});
	});

	it('skips the write when a recent entry exists for the same IP (spam throttle)', async () => {
		const { supabase, insert } = makeThrottleClient([{ log_id: 'recent-log' }]);

		const audited = await insertThrottledInjectionAudit(supabase, {
			ipAddress: '127.0.0.1',
			field: 'email',
			kind: 'html-tag',
			snippet: '<script>alert(1)</script>'
		});

		expect(audited).toBe(false);
		expect(insert).not.toHaveBeenCalled();
	});

	it('fails open to auditing when the throttle check errors', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase, insert } = makeThrottleClient(null, new Error('transport down'));

		const audited = await insertThrottledInjectionAudit(supabase, {
			ipAddress: '127.0.0.1',
			field: 'email',
			kind: 'javascript-uri',
			snippet: 'javascript:alert(1)'
		});

		expect(audited).toBe(true);
		expect(error).toHaveBeenCalledWith(
			'Failed to check recent injection attempts:',
			expect.any(Error)
		);
		expect(insert).toHaveBeenCalledTimes(1);
	});
});
