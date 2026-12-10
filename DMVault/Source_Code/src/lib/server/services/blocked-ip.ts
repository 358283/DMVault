import { createServiceClient } from '$lib/server/supabase/admin';
import { normalizeIp } from '$lib/utils/ip';

/**
 * Pre-authentication IP denylist cache.
 *
 * The hook runs on every request, so a database round trip per request would
 * tax every page load. This module keeps the active block list in memory for
 * a short TTL and refreshes it with the service-role client (the view is
 * granted to `service_role`; the browser never sees the list).
 *
 * Per-instance caveat: like the rate limiter, the cache lives in one
 * serverless instance. A new block takes effect within 30 seconds per
 * instance; a cold start starts empty and fetches on the first request.
 *
 * Failure policy: a failed refresh keeps the previous list (a stale block is
 * safer than a bypass). With no previous list, the request is allowed (fail
 * open) and the failure is logged at most once a minute.
 */

export const BLOCKED_IP_CACHE_TTL_MS = 30_000;

const FAILURE_LOG_INTERVAL_MS = 60_000;

let cache = new Set<string>();
let fetchedAt = 0;
let inFlight: Promise<Set<string>> | null = null;
let lastFailureLogAt = 0;

function logFailure(error: unknown): void {
	const now = Date.now();
	if (now - lastFailureLogAt < FAILURE_LOG_INTERVAL_MS) return;
	lastFailureLogAt = now;
	console.error('Blocked-IP lookup failed; using the last known list:', error);
}

async function fetchBlockedIps(): Promise<Set<string>> {
	const supabase = createServiceClient();
	const { data, error } = await supabase.schema('api').from('blocked_ips').select('ip_address');

	if (error) throw error;

	const next = new Set<string>();
	for (const row of data ?? []) {
		if (typeof row.ip_address === 'string') {
			next.add(normalizeIp(row.ip_address));
		}
	}
	return next;
}

async function refresh(now: number): Promise<Set<string>> {
	inFlight ??= fetchBlockedIps()
		.then((next) => {
			cache = next;
			fetchedAt = now;
			return next;
		})
		.catch((error) => {
			logFailure(error);
			// Back off for one TTL so a database outage does not turn every
			// request into a retry. Keep the stale list when one exists.
			fetchedAt = now;
			return cache.size > 0 ? cache : new Set<string>();
		})
		.finally(() => {
			inFlight = null;
		});

	return inFlight;
}

/** True when `ip` is on the active denylist. Fails open with no cache. */
export async function isIpBlocked(ip: string, now: number = Date.now()): Promise<boolean> {
	const normalized = normalizeIp(ip);
	if (!normalized) return false;

	if (now - fetchedAt >= BLOCKED_IP_CACHE_TTL_MS) {
		await refresh(now);
	}

	return cache.has(normalized);
}

/**
 * Forces the next lookup to refetch. Called after a successful block so the
 * same instance sees the new row immediately; other instances pick it up
 * within the TTL.
 */
export function invalidateBlockedIpCache(): void {
	fetchedAt = 0;
}

/** Test/HMR reset. */
export function resetBlockedIpCache(): void {
	cache = new Set<string>();
	fetchedAt = 0;
	inFlight = null;
	lastFailureLogAt = 0;
}
