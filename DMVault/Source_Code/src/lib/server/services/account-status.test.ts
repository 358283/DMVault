import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAccountStatus } from './account-status';

const TRANSPORT_ERROR = {
	message: 'TypeError: fetch failed',
	details: 'ConnectTimeoutError: Connect Timeout Error',
	hint: '',
	code: ''
};

const PROFILE = {
	user_id: 'a47ac10b-58cc-4372-a567-0e02b2c3d499',
	role: 'Encoder',
	first_name: 'Ada',
	middle_name: null,
	last_name: 'Lovelace',
	is_active: true,
	contact_number: null,
	address: null,
	created_at: '2026-01-01T00:00:00.000Z',
	updated_at: '2026-01-01T00:00:00.000Z'
};

function makeSupabase(result: { data: unknown; error: unknown }) {
	const maybeSingle = vi.fn().mockResolvedValue(result);
	const rpc = vi.fn().mockReturnValue({ maybeSingle });
	const schema = vi.fn().mockReturnValue({ rpc });
	return { supabase: { schema } as unknown as SupabaseClient, schema, rpc, maybeSingle };
}

describe('getAccountStatus', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('reports an active profile', async () => {
		const { supabase, schema, rpc, maybeSingle } = makeSupabase({
			data: PROFILE,
			error: null
		});

		const result = await getAccountStatus(supabase);

		expect(result).toEqual({ status: 'active', profile: PROFILE });
		expect(schema).toHaveBeenCalledWith('api');
		expect(rpc).toHaveBeenCalledWith('get_my_profile');
		expect(maybeSingle).toHaveBeenCalled();
	});

	it('reports an archived profile and keeps it for the audit name', async () => {
		const archived = { ...PROFILE, is_active: false };
		const { supabase } = makeSupabase({ data: archived, error: null });

		await expect(getAccountStatus(supabase)).resolves.toEqual({
			status: 'archived',
			profile: archived
		});
	});

	it('treats a missing profile row as blocked', async () => {
		const { supabase } = makeSupabase({ data: null, error: null });

		await expect(getAccountStatus(supabase)).resolves.toEqual({
			status: 'archived',
			profile: null
		});
	});

	it('reports unavailable (and logs the condensed cause) on a transport failure', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase({ data: null, error: TRANSPORT_ERROR });

		await expect(getAccountStatus(supabase)).resolves.toEqual({
			status: 'unavailable',
			profile: null
		});
		expect(errorSpy).toHaveBeenCalledWith(
			expect.stringContaining('Failed to verify account status:')
		);
		expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('ConnectTimeoutError'));
	});
});
