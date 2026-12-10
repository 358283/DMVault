import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockedCreateServiceClient } = vi.hoisted(() => ({
	mockedCreateServiceClient: vi.fn()
}));

vi.mock('$lib/server/supabase/admin', () => ({
	createServiceClient: mockedCreateServiceClient
}));

const { BLOCKED_IP_CACHE_TTL_MS, invalidateBlockedIpCache, isIpBlocked, resetBlockedIpCache } =
	await import('./blocked-ip');

function mockRows(rows: Array<{ ip_address: string }> | null, error: unknown = null) {
	const select = vi.fn().mockResolvedValue({ data: rows, error });
	const from = vi.fn().mockReturnValue({ select });
	const schema = vi.fn().mockReturnValue({ from });
	mockedCreateServiceClient.mockReturnValue({ schema });
	return { select, from, schema };
}

beforeEach(() => {
	vi.clearAllMocks();
	resetBlockedIpCache();
});

describe('isIpBlocked', () => {
	it('fetches the active list and matches a blocked IP', async () => {
		const { select } = mockRows([{ ip_address: '203.0.113.9' }]);

		expect(await isIpBlocked('203.0.113.9', 1_000_000)).toBe(true);
		expect(select).toHaveBeenCalledTimes(1);
	});

	it('reuses the cache within the TTL', async () => {
		const { select } = mockRows([{ ip_address: '203.0.113.9' }]);

		await isIpBlocked('203.0.113.9', 1_000_000);
		expect(await isIpBlocked('198.51.100.4', 1_000_000 + 1_000)).toBe(false);
		expect(select).toHaveBeenCalledTimes(1);
	});

	it('refreshes after the TTL', async () => {
		const first = mockRows([{ ip_address: '203.0.113.9' }]);
		await isIpBlocked('203.0.113.9', 1_000_000);

		const second = mockRows([{ ip_address: '198.51.100.4' }]);
		expect(await isIpBlocked('198.51.100.4', 1_000_000 + BLOCKED_IP_CACHE_TTL_MS)).toBe(true);

		expect(first.select).toHaveBeenCalledTimes(1);
		expect(second.select).toHaveBeenCalledTimes(1);
	});

	it('matches normalized IPv4-mapped and loopback forms', async () => {
		mockRows([{ ip_address: '::ffff:203.0.113.9' }, { ip_address: '::1' }]);

		expect(await isIpBlocked('203.0.113.9', 1_000_000)).toBe(true);
		expect(await isIpBlocked('127.0.0.1', 1_000_001)).toBe(true);
	});

	it('fails open when the first lookup fails', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		mockRows(null, { message: 'fetch failed' });

		expect(await isIpBlocked('203.0.113.9', 1_000_000)).toBe(false);
		expect(errorSpy).toHaveBeenCalled();

		errorSpy.mockRestore();
	});

	it('keeps the stale list when a refresh fails', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		mockRows([{ ip_address: '203.0.113.9' }]);
		await isIpBlocked('203.0.113.9', 1_000_000);

		mockRows(null, { message: 'fetch failed' });
		expect(await isIpBlocked('203.0.113.9', 1_000_000 + BLOCKED_IP_CACHE_TTL_MS)).toBe(true);
		expect(errorSpy).toHaveBeenCalled();

		errorSpy.mockRestore();
	});

	it('backs off after a failed refresh', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { select } = mockRows(null, { message: 'fetch failed' });

		await isIpBlocked('203.0.113.9', 1_000_000);
		await isIpBlocked('203.0.113.9', 1_000_000 + 1_000);

		expect(select).toHaveBeenCalledTimes(1);
		errorSpy.mockRestore();
	});

	it('refetches after invalidation', async () => {
		const first = mockRows([{ ip_address: '203.0.113.9' }]);
		await isIpBlocked('203.0.113.9', 1_000_000);

		invalidateBlockedIpCache();
		const second = mockRows([{ ip_address: '198.51.100.4' }]);
		expect(await isIpBlocked('198.51.100.4', 1_000_001)).toBe(true);

		expect(first.select).toHaveBeenCalledTimes(1);
		expect(second.select).toHaveBeenCalledTimes(1);
	});

	it('deduplicates concurrent refreshes', async () => {
		let resolveFetch: (value: {
			data: Array<{ ip_address: string }>;
			error: null;
		}) => void = () => {};
		const pending = new Promise<{ data: Array<{ ip_address: string }>; error: null }>((resolve) => {
			resolveFetch = resolve;
		});
		const select = vi.fn().mockReturnValue(pending);
		const from = vi.fn().mockReturnValue({ select });
		const schema = vi.fn().mockReturnValue({ from });
		mockedCreateServiceClient.mockReturnValue({ schema });

		const first = isIpBlocked('203.0.113.9', 1_000_000);
		const second = isIpBlocked('198.51.100.4', 1_000_000);
		resolveFetch({ data: [{ ip_address: '203.0.113.9' }], error: null });

		await Promise.all([first, second]);
		expect(select).toHaveBeenCalledTimes(1);
	});
});
