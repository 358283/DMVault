import { beforeEach, describe, expect, it } from 'vitest';
import {
	buildRateLimitHeaders,
	consumeRateLimit,
	normalizeClientAddress,
	RATE_LIMIT_MAX_KEYS,
	rateLimitResponse,
	resetRateLimiter,
	resolveRateLimitPolicy,
	type RateLimitDecision,
	type RateLimitPolicy
} from './rate-limit';

const PAGE_POLICY: RateLimitPolicy = { bucket: 'page', limit: 3, windowMs: 1000 };

function decision(overrides: Partial<RateLimitDecision> = {}): RateLimitDecision {
	return {
		allowed: false,
		limit: 60,
		remaining: 0,
		retryAfterSeconds: 42,
		resetAtSeconds: 1_700_000_000,
		...overrides
	};
}

beforeEach(() => {
	resetRateLimiter();
});

describe('resolveRateLimitPolicy', () => {
	it.each([
		['/login', 'GET', 'auth'],
		['/login/verify-2fa', 'POST', 'auth'],
		['/forgot-password', 'POST', 'auth'],
		['/reset-password', 'POST', 'auth'],
		['/setup', 'POST', 'auth'],
		['/auth/callback', 'GET', 'auth'],
		['/api/ping', 'GET', 'api'],
		['/api/search', 'POST', 'api'],
		['/dashboard', 'POST', 'mutation'],
		['/dashboard', 'GET', 'page'],
		['/dashboard/__data.json', 'GET', 'page']
	] as const)('maps %s %s to the %s bucket', (pathname, method, bucket) => {
		expect(resolveRateLimitPolicy(pathname, method)?.bucket).toBe(bucket);
	});

	it('uses generous auth and api limits', () => {
		expect(resolveRateLimitPolicy('/login', 'POST')).toMatchObject({
			limit: 60,
			windowMs: 600_000
		});
		expect(resolveRateLimitPolicy('/api/ping', 'GET')).toMatchObject({
			limit: 120,
			windowMs: 60_000
		});
	});

	it('matches auth prefixes on segment boundaries only', () => {
		expect(resolveRateLimitPolicy('/loginfoo', 'GET')?.bucket).toBe('page');
		expect(resolveRateLimitPolicy('/setups', 'GET')?.bucket).toBe('page');
	});

	it.each([
		['/_app/immutable/entry.js', 'GET'],
		['/favicon.ico', 'GET'],
		['/robots.txt', 'GET'],
		['/noise.png', 'GET'],
		['/styles.css', 'GET'],
		['/api/cron/purge-archived', 'POST'],
		['/api/ping', 'OPTIONS'],
		['/api/ping', 'HEAD']
	] as const)('skips %s %s', (pathname, method) => {
		expect(resolveRateLimitPolicy(pathname, method)).toBeNull();
	});
});

describe('consumeRateLimit', () => {
	it('allows requests below capacity and denies at capacity', () => {
		const first = consumeRateLimit('page', 'ip:test', PAGE_POLICY, 0);
		const second = consumeRateLimit('page', 'ip:test', PAGE_POLICY, 0);
		const third = consumeRateLimit('page', 'ip:test', PAGE_POLICY, 0);
		const fourth = consumeRateLimit('page', 'ip:test', PAGE_POLICY, 0);

		expect([first.allowed, second.allowed, third.allowed]).toEqual([true, true, true]);
		expect([first.remaining, second.remaining, third.remaining]).toEqual([2, 1, 0]);
		expect(fourth).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 1 });
		expect(fourth.resetAtSeconds).toBe(1);
	});

	it('refills one token after the refill interval', () => {
		for (let i = 0; i < 3; i += 1) consumeRateLimit('page', 'ip:test', PAGE_POLICY, 0);

		const denied = consumeRateLimit('page', 'ip:test', PAGE_POLICY, 333);
		const allowed = consumeRateLimit('page', 'ip:test', PAGE_POLICY, 334);

		expect(denied.allowed).toBe(false);
		expect(allowed.allowed).toBe(true);
	});

	it('consumes a burst then refills steadily', () => {
		const policy: RateLimitPolicy = { bucket: 'page', limit: 5, windowMs: 1000 };
		const burst = Array.from({ length: 6 }, () => consumeRateLimit('page', 'ip:burst', policy, 0));

		expect(burst.map((d) => d.allowed)).toEqual([true, true, true, true, true, false]);

		const afterWindow = Array.from({ length: 6 }, () =>
			consumeRateLimit('page', 'ip:burst', policy, 1000)
		);

		expect(afterWindow.map((d) => d.allowed)).toEqual([true, true, true, true, true, false]);
	});

	it('isolates subjects and buckets', () => {
		const policy: RateLimitPolicy = { bucket: 'page', limit: 1, windowMs: 60_000 };

		expect(consumeRateLimit('page', 'user:a', policy, 0).allowed).toBe(true);
		expect(consumeRateLimit('page', 'user:a', policy, 0).allowed).toBe(false);
		expect(consumeRateLimit('page', 'user:b', policy, 0).allowed).toBe(true);
		expect(consumeRateLimit('api', 'user:a', policy, 0).allowed).toBe(true);
		expect(consumeRateLimit('page', 'ip:a', policy, 0).allowed).toBe(true);
	});

	it('clears all state with resetRateLimiter', () => {
		const policy: RateLimitPolicy = { bucket: 'page', limit: 1, windowMs: 60_000 };
		consumeRateLimit('page', 'ip:test', policy, 0);

		resetRateLimiter();

		expect(consumeRateLimit('page', 'ip:test', policy, 0)).toMatchObject({
			allowed: true,
			remaining: 0
		});
	});

	it('caps the store and evicts the oldest key first', () => {
		const policy: RateLimitPolicy = { bucket: 'page', limit: 1, windowMs: 60_000 };

		consumeRateLimit('page', 'oldest', policy, 0);
		expect(consumeRateLimit('page', 'oldest', policy, 0).allowed).toBe(false);

		for (let i = 0; i < RATE_LIMIT_MAX_KEYS - 1; i += 1) {
			consumeRateLimit('page', `subject-${i}`, policy, 0);
		}

		consumeRateLimit('page', 'newcomer', policy, 0);

		expect(consumeRateLimit('page', 'oldest', policy, 0)).toMatchObject({
			allowed: true,
			remaining: 0
		});
	});

	it('fails open for an invalid policy', () => {
		const invalid: RateLimitPolicy = { bucket: 'page', limit: 0, windowMs: 0 };

		expect(consumeRateLimit('page', 'ip:test', invalid, 0).allowed).toBe(true);
		expect(consumeRateLimit('page', 'ip:test', invalid, 0).allowed).toBe(true);
	});

	it('falls back to the wall clock for a non-finite clock value', () => {
		expect(consumeRateLimit('page', 'ip:nan', PAGE_POLICY, Number.NaN)).toMatchObject({
			allowed: true,
			limit: 3,
			remaining: 2
		});
		expect(
			consumeRateLimit('page', 'ip:infinite', PAGE_POLICY, Number.POSITIVE_INFINITY)
		).toMatchObject({ allowed: true, remaining: 2 });
	});

	it('does not refill or crash when the clock moves backwards', () => {
		const policy: RateLimitPolicy = { bucket: 'page', limit: 1, windowMs: 60_000 };
		consumeRateLimit('page', 'ip:test', policy, 1000);

		expect(consumeRateLimit('page', 'ip:test', policy, 500).allowed).toBe(false);
	});

	it('rounds Retry-After and reset time up to whole seconds', () => {
		const policy: RateLimitPolicy = { bucket: 'page', limit: 1, windowMs: 3000 };
		consumeRateLimit('page', 'ip:test', policy, 0);

		const denied = consumeRateLimit('page', 'ip:test', policy, 1500);

		expect(denied.retryAfterSeconds).toBe(2);
		expect(denied.resetAtSeconds).toBe(3);
	});
});

describe('buildRateLimitHeaders', () => {
	it('serializes the decision as standard headers', () => {
		expect(buildRateLimitHeaders(decision())).toEqual({
			'X-RateLimit-Limit': '60',
			'X-RateLimit-Remaining': '0',
			'X-RateLimit-Reset': '1700000000'
		});
	});
});

describe('rateLimitResponse', () => {
	it('returns JSON for API paths', async () => {
		const response = rateLimitResponse('/api/ping', decision());

		expect(response.status).toBe(429);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('retry-after')).toBe('42');
		expect(response.headers.get('x-ratelimit-limit')).toBe('60');
		expect(await response.json()).toEqual({ error: 'Too many requests' });
	});

	it('returns JSON when the client prefers JSON', () => {
		const response = rateLimitResponse('/dashboard', decision(), 'application/json');

		expect(response.headers.get('content-type')).toBe('application/json');
	});

	it('returns plain text for HTML clients', async () => {
		const response = rateLimitResponse('/dashboard', decision(), 'text/html');

		expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
		expect(await response.text()).toBe('Too many requests');
	});
});

describe('normalizeClientAddress', () => {
	it('maps loopback IPv6 to IPv4 and leaves other addresses alone', () => {
		expect(normalizeClientAddress('::1')).toBe('127.0.0.1');
		expect(normalizeClientAddress('203.0.113.9')).toBe('203.0.113.9');
	});
});
