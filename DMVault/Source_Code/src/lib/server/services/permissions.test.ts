import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { verifyPermission, verifyPermissions } from './permissions';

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

describe('verifyPermissions', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('reports verified permissions from a successful check', async () => {
		const result = await verifyPermissions(makeSupabase(['users.view', 'users.edit']));

		expect(result).toEqual({
			status: 'verified',
			permissions: ['users.view', 'users.edit']
		});
	});

	it('treats an empty successful check as a verified denial, not unavailable', async () => {
		// `data: null` with no error is a real "granted nothing" answer — it must
		// keep failing closed (403), not become a 503.
		const result = await verifyPermissions(makeSupabase(null));

		expect(result).toEqual({ status: 'verified', permissions: [] });
	});

	it('reports unavailable (and logs) when the check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const result = await verifyPermissions(makeSupabase(null, TRANSPORT_ERROR));

		expect(result).toEqual({ status: 'unavailable', error: TRANSPORT_ERROR });
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
	});
});

describe('verifyPermission', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('grants a key that is present', async () => {
		await expect(verifyPermission(makeSupabase(['files.view']), 'files.view')).resolves.toBe(
			'granted'
		);
	});

	it('denies a key that is absent from a successful check', async () => {
		await expect(verifyPermission(makeSupabase(['files.view']), 'files.archive')).resolves.toBe(
			'denied'
		);
	});

	it('never reports a failed check as denied', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);

		await expect(verifyPermission(makeSupabase(null, TRANSPORT_ERROR), 'files.view')).resolves.toBe(
			'unavailable'
		);
	});
});
