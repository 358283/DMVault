import { describe, expect, it } from 'vitest';
import { normalizeIp } from './ip';

describe('normalizeIp', () => {
	it('maps IPv6 loopback to IPv4 loopback', () => {
		expect(normalizeIp('::1')).toBe('127.0.0.1');
	});

	it('strips IPv4-mapped IPv6 prefixes', () => {
		expect(normalizeIp('::ffff:203.0.113.9')).toBe('203.0.113.9');
	});

	it('lowercases, trims, and removes brackets from IPv6', () => {
		expect(normalizeIp(' [2001:DB8::1] ')).toBe('2001:db8::1');
	});

	it('leaves IPv4 and plain IPv6 unchanged', () => {
		expect(normalizeIp('203.0.113.9')).toBe('203.0.113.9');
		expect(normalizeIp('2001:db8::1')).toBe('2001:db8::1');
	});
});
