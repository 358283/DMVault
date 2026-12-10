import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveIpLocation, resolveIpLocations } from './geoip';

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('resolveIpLocation', () => {
	it('returns null for missing IPs without hitting the network', async () => {
		const fetchSpy = vi.fn();
		vi.stubGlobal('fetch', fetchSpy);
		expect(await resolveIpLocation(null)).toBeNull();
		expect(await resolveIpLocation(undefined)).toBeNull();
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('labels private and loopback IPs locally without a lookup', async () => {
		const fetchSpy = vi.fn();
		vi.stubGlobal('fetch', fetchSpy);
		expect(await resolveIpLocation('127.0.0.1')).toBe('Private network');
		expect(await resolveIpLocation('192.168.1.20')).toBe('Private network');
		expect(await resolveIpLocation('::1')).toBe('Private network');
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('formats the ipwho.is payload as "City, Country"', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue({
				ok: true,
				json: async () => ({
					success: true,
					city: 'Seoul',
					region: 'Seoul',
					country: 'South Korea'
				})
			})
		);
		expect(await resolveIpLocation('8.8.8.8')).toBe('Seoul, South Korea');
	});

	it('returns null when the lookup fails or times out', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
		expect(await resolveIpLocation('8.8.8.8')).toBeNull();

		vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
		expect(await resolveIpLocation('8.8.8.8')).toBeNull();
	});
});

describe('resolveIpLocations', () => {
	it('dedupes IPs and resolves them in one batch', async () => {
		const fetchSpy = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({
				success: true,
				city: 'Quezon City',
				region: 'NCR',
				country: 'Philippines'
			})
		});
		vi.stubGlobal('fetch', fetchSpy);

		const locations = await resolveIpLocations(['8.8.8.8', '8.8.8.8', null, '10.0.0.1']);

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(locations.get('8.8.8.8')).toBe('Quezon City, Philippines');
		expect(locations.get('10.0.0.1')).toBe('Private network');
		expect(locations.size).toBe(2);
	});
});
