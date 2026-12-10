import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { load } from './+page.server';

const { fetchSystemHealthMock, fetchWebAnalyticsMock, fetchSpeedVitalsMock } = vi.hoisted(() => ({
	fetchSystemHealthMock: vi.fn(),
	fetchWebAnalyticsMock: vi.fn(),
	fetchSpeedVitalsMock: vi.fn()
}));

vi.mock('$lib/server/queries/system-health', () => ({ fetchSystemHealth: fetchSystemHealthMock }));
vi.mock('$lib/server/services/vercel-analytics', () => ({
	fetchWebAnalytics: fetchWebAnalyticsMock,
	fetchSpeedVitals: fetchSpeedVitalsMock
}));

/** The shape supabase-js produces for a failed fetch (undici timeout). */
const TRANSPORT_ERROR = {
	message: 'TypeError: fetch failed',
	details: 'ConnectTimeoutError: Connect Timeout Error',
	hint: '',
	code: ''
};

function makeSupabase(permissions: string[] | null, error: unknown = null) {
	const rpc = vi.fn().mockResolvedValue({ data: permissions, error });
	return { schema: vi.fn().mockReturnValue({ rpc }) } as unknown as SupabaseClient;
}

function makeEvent(supabase: unknown) {
	return { depends: vi.fn(), locals: { supabase } };
}

describe('system/health load — permission verification (503 ≠ 403)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('403 when the check verified a denial', async () => {
		await expect(load(makeEvent(makeSupabase(['files.view'])) as never)).rejects.toMatchObject({
			status: 403
		});
	});

	it('503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		await expect(
			load(makeEvent(makeSupabase(null, TRANSPORT_ERROR)) as never)
		).rejects.toMatchObject({ status: 503 });
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
	});

	it('loads the health snapshot when system.health is granted', async () => {
		fetchSystemHealthMock.mockResolvedValue({ database: 'healthy' });
		fetchWebAnalyticsMock.mockResolvedValue({ visitors: 42 });
		fetchSpeedVitalsMock.mockResolvedValue({ lcp: 1.2 });

		const result = await load(makeEvent(makeSupabase(['system.health'])) as never);

		expect(result.health).toEqual({ database: 'healthy' });
		expect(result.analytics).toEqual({ visitors: 42, vitals: { lcp: 1.2 } });
	});
});
