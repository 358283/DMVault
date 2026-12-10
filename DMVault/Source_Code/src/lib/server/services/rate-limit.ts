/**
 * Per-instance in-memory rate limiter (token bucket).
 *
 * The store lives in the memory of a single serverless instance: it does not
 * coordinate across Vercel instances and resets on cold start. Treat it as a
 * flood gate, not as a global limit. The DB-persisted login lockout
 * (`private.login_attempts` + `api.pre_check_login_lockout`) remains the
 * authoritative credential-stuffing defense.
 *
 * Callers must fail open: catch any unexpected error and let the request
 * through. The interface is deliberately store-agnostic so a future DB or
 * Redis implementation can replace the Map without changing the hook.
 */

import { normalizeIp } from '$lib/utils/ip';
import { isStaticAssetPath } from '$lib/utils/static-path';

export type RateLimitBucket = 'auth' | 'api' | 'mutation' | 'page';

export interface RateLimitPolicy {
	bucket: RateLimitBucket;
	limit: number;
	windowMs: number;
}

export interface RateLimitDecision {
	allowed: boolean;
	limit: number;
	remaining: number;
	retryAfterSeconds: number;
	resetAtSeconds: number;
}

interface BucketState {
	tokens: number;
	updatedAt: number;
	limit: number;
	windowMs: number;
}

/** Hard cap on tracked keys; the oldest insertion-order key is evicted past it. */
export const RATE_LIMIT_MAX_KEYS = 10_000;

const SWEEP_EVERY = 256;

const POLICIES: Record<RateLimitBucket, RateLimitPolicy> = {
	auth: { bucket: 'auth', limit: 60, windowMs: 10 * 60_000 },
	api: { bucket: 'api', limit: 120, windowMs: 60_000 },
	mutation: { bucket: 'mutation', limit: 60, windowMs: 60_000 },
	page: { bucket: 'page', limit: 600, windowMs: 60_000 }
};

const AUTH_PREFIXES = ['/login', '/forgot-password', '/reset-password', '/setup', '/auth'];
const SKIPPED_PATHS = new Set(['/favicon.ico', '/robots.txt']);

const buckets = new Map<string, BucketState>();
let consumeCount = 0;

function matchesPrefix(pathname: string, prefix: string): boolean {
	return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Maps a request to its bucket, or `null` when the request is not limited. */
export function resolveRateLimitPolicy(pathname: string, method: string): RateLimitPolicy | null {
	const verb = method.toUpperCase();

	if (verb === 'OPTIONS' || verb === 'HEAD') return null;
	if (SKIPPED_PATHS.has(pathname)) return null;
	if (pathname.startsWith('/_app') || pathname.startsWith('/api/cron')) return null;
	if (isStaticAssetPath(pathname)) return null;

	if (AUTH_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))) return POLICIES.auth;
	if (pathname.startsWith('/api/')) return POLICIES.api;
	if (verb !== 'GET') return POLICIES.mutation;
	return POLICIES.page;
}

/** Normalizes addresses the same way the route actions and audit writes do. */
export function normalizeClientAddress(ip: string): string {
	return normalizeIp(ip);
}

function refill(state: BucketState, now: number): void {
	// A backwards clock is clamped to the last observation instead of
	// subtracting tokens.
	const at = Math.max(now, state.updatedAt);
	const elapsed = at - state.updatedAt;
	if (elapsed <= 0) return;

	state.tokens = Math.min(state.limit, state.tokens + elapsed * (state.limit / state.windowMs));
	state.updatedAt = at;
}

function isRefilled(state: BucketState, now: number): boolean {
	const at = Math.max(now, state.updatedAt);
	const tokens = Math.min(
		state.limit,
		state.tokens + (at - state.updatedAt) * (state.limit / state.windowMs)
	);
	return tokens >= state.limit;
}

/** Drops buckets that would be indistinguishable from a fresh one. */
function sweepRefilled(now: number): void {
	for (const [key, state] of buckets) {
		if (isRefilled(state, now)) buckets.delete(key);
	}
}

/**
 * Consumes one token from `bucket:subject`. A non-finite clock falls back to
 * `Date.now()`; an invalid policy fails open without storing state.
 */
export function consumeRateLimit(
	bucket: RateLimitBucket,
	subject: string,
	policy: RateLimitPolicy,
	now?: number
): RateLimitDecision {
	const requested = now ?? Date.now();
	const timestamp = Number.isFinite(requested) ? requested : Date.now();

	if (!(policy.limit > 0) || !(policy.windowMs > 0)) {
		return {
			allowed: true,
			limit: Math.max(0, policy.limit),
			remaining: Math.max(0, policy.limit),
			retryAfterSeconds: 0,
			resetAtSeconds: Math.ceil(timestamp / 1000)
		};
	}

	consumeCount += 1;
	if (consumeCount % SWEEP_EVERY === 0) sweepRefilled(timestamp);

	const key = `${bucket}:${subject}`;
	let state = buckets.get(key);

	if (!state) {
		if (buckets.size >= RATE_LIMIT_MAX_KEYS) {
			sweepRefilled(timestamp);

			if (buckets.size >= RATE_LIMIT_MAX_KEYS) {
				const oldest = buckets.keys().next().value;
				if (oldest !== undefined) buckets.delete(oldest);
			}
		}

		state = {
			tokens: policy.limit,
			updatedAt: timestamp,
			limit: policy.limit,
			windowMs: policy.windowMs
		};
		buckets.set(key, state);
	} else {
		state.limit = policy.limit;
		state.windowMs = policy.windowMs;
		state.tokens = Math.min(state.tokens, state.limit);
		refill(state, timestamp);
	}

	const rate = state.limit / state.windowMs;
	const allowed = state.tokens >= 1;
	if (allowed) state.tokens -= 1;

	return {
		allowed,
		limit: state.limit,
		remaining: Math.floor(state.tokens + 1e-9),
		retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((1 - state.tokens) / rate / 1000)),
		resetAtSeconds: Math.ceil((timestamp + (state.limit - state.tokens) / rate) / 1000)
	};
}

/** Standard rate-limit headers (present on every limited response). */
export function buildRateLimitHeaders(decision: RateLimitDecision): Record<string, string> {
	return {
		'X-RateLimit-Limit': String(decision.limit),
		'X-RateLimit-Remaining': String(decision.remaining),
		'X-RateLimit-Reset': String(decision.resetAtSeconds)
	};
}

/** Builds the 429 response: JSON for API/JSON clients, plain text otherwise. */
export function rateLimitResponse(
	pathname: string,
	decision: RateLimitDecision,
	acceptHeader?: string | null
): Response {
	const headers = new Headers(buildRateLimitHeaders(decision));
	headers.set('Retry-After', String(decision.retryAfterSeconds));
	headers.set('Cache-Control', 'no-store');

	const wantsJson =
		pathname.startsWith('/api/') || (acceptHeader ?? '').toLowerCase().includes('application/json');

	if (wantsJson) {
		headers.set('Content-Type', 'application/json');
		return new Response(JSON.stringify({ error: 'Too many requests' }), {
			status: 429,
			headers
		});
	}

	headers.set('Content-Type', 'text/plain; charset=utf-8');
	return new Response('Too many requests', { status: 429, headers });
}

/** Clears all buckets. Used by tests (and safe to call on HMR reload). */
export function resetRateLimiter(): void {
	buckets.clear();
	consumeCount = 0;
}
