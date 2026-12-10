import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchBlockedIpEntries } from './blocked-ips';

const BLOCK_ID = '123e4567-e89b-12d3-a456-426614174000';

const ENTRY = {
	id: BLOCK_ID,
	ip_address: '203.0.113.9',
	reason: 'Blocked from audit log: Failed Login',
	blocked_by: null,
	blocked_by_name: 'System',
	source_log_id: null,
	created_at: '2026-10-31T08:00:00Z',
	expires_at: null
};

function makeSupabase(result: { data: unknown; error: unknown }) {
	const rpc = vi.fn().mockResolvedValue(result);
	return {
		supabase: { schema: vi.fn().mockReturnValue({ rpc }) } as unknown as SupabaseClient,
		rpc
	};
}

describe('fetchBlockedIpEntries', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('returns the active blocks from api.list_blocked_ips', async () => {
		const { supabase, rpc } = makeSupabase({ data: [ENTRY], error: null });

		const result = await fetchBlockedIpEntries(supabase);

		expect(rpc).toHaveBeenCalledWith('list_blocked_ips');
		expect(result).toEqual({ entries: [ENTRY], error: null });
	});

	it('returns an empty list and a display error when the RPC fails', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase({ data: null, error: { message: 'boom' } });

		const result = await fetchBlockedIpEntries(supabase);

		expect(result).toEqual({ entries: [], error: 'Failed to load blocked IP addresses.' });
		expect(errorSpy).toHaveBeenCalled();
	});

	it('treats a null payload as an empty list', async () => {
		const { supabase } = makeSupabase({ data: null, error: null });

		await expect(fetchBlockedIpEntries(supabase)).resolves.toEqual({
			entries: [],
			error: null
		});
	});
});
