import { describe, expect, it, vi } from 'vitest';
import { formatSupabaseError, isTransportError, withTransportRetry } from './transport';

const UNDICI_DUMP = [
	'TypeError: fetch failed',
	'',
	'Caused by: ConnectTimeoutError: Connect Timeout Error (attempted address: db.example:443, timeout: 10000ms)',
	'ConnectTimeoutError: Connect Timeout Error (attempted address: db.example:443, timeout: 10000ms)',
	'    at onConnectTimeout (node:internal/deps/undici/undici:2602:28)',
	'    at Immediate._onImmediate (node:internal/deps/undici/undici:2568:35)'
].join('\n');

describe('isTransportError', () => {
	it('recognises the live supabase-js transport shape', () => {
		expect(isTransportError({ message: 'TypeError: fetch failed', details: UNDICI_DUMP })).toBe(
			true
		);
	});

	it('recognises other transport signatures', () => {
		expect(isTransportError({ message: 'ECONNRESET' })).toBe(true);
		expect(isTransportError({ cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } })).toBe(true);
	});

	it('does not flag PostgREST verdicts or empty values', () => {
		expect(isTransportError({ message: 'permission denied', code: '42501' })).toBe(false);
		expect(isTransportError(null)).toBe(false);
		expect(isTransportError(undefined)).toBe(false);
		expect(isTransportError('boom')).toBe(false);
	});
});

describe('formatSupabaseError', () => {
	it('condenses the undici dump to its cause line', () => {
		expect(formatSupabaseError({ message: 'TypeError: fetch failed', details: UNDICI_DUMP })).toBe(
			'TypeError: fetch failed (ConnectTimeoutError: Connect Timeout Error (attempted address: db.example:443, timeout: 10000ms))'
		);
	});

	it('falls back to the bare message without details', () => {
		expect(formatSupabaseError({ message: 'permission denied' })).toBe('permission denied');
	});
});

describe('withTransportRetry', () => {
	const wait = async () => undefined;

	it('returns on the first success', async () => {
		const attempt = vi.fn().mockResolvedValue({ data: [1], error: null });

		const result = await withTransportRetry(attempt, { wait });

		expect(result).toEqual({ data: [1], error: null });
		expect(attempt).toHaveBeenCalledTimes(1);
	});

	it('retries transport failures then succeeds', async () => {
		const attempt = vi
			.fn()
			.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: fetch failed' } })
			.mockResolvedValueOnce({ data: [1], error: null });

		const result = await withTransportRetry(attempt, { wait });

		expect(result).toEqual({ data: [1], error: null });
		expect(attempt).toHaveBeenCalledTimes(2);
	});

	it('gives up after the attempt cap and returns the last transport error', async () => {
		const attempt = vi
			.fn()
			.mockResolvedValue({ data: null, error: { message: 'TypeError: fetch failed' } });

		const result = await withTransportRetry(attempt, { attempts: 3, wait });

		expect(attempt).toHaveBeenCalledTimes(3);
		expect(result.error).toEqual({ message: 'TypeError: fetch failed' });
	});

	it('never retries a non-transport error', async () => {
		const attempt = vi
			.fn()
			.mockResolvedValue({ data: null, error: { message: 'permission denied' } });

		const result = await withTransportRetry(attempt, { wait });

		expect(attempt).toHaveBeenCalledTimes(1);
		expect(result.error).toEqual({ message: 'permission denied' });
	});
});
