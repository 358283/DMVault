import type { SupabaseClient } from '@supabase/supabase-js';
import { hasPermission, type PermissionKey } from '$lib/constants/permissions';

/**
 * Permission-verification guard (503 ≠ 403).
 *
 * `api.get_my_permissions()` resolves `{ data: null, error }` when the call
 * itself fails — an undici `ConnectTimeoutError` on a Supabase blip, a DNS
 * failure, a PostgREST 5xx. Reading only `data` (`const { data } = await …`)
 * collapses "could not verify" into "verified: denied", so a transport failure
 * renders as a 403 and hides the real cause from whoever is on call.
 *
 * Every permission gate goes through this module so the two outcomes stay
 * distinguishable: reply **503** (honest and retryable) when the check could
 * not be performed, and reserve **403** for a *successful* check that came back
 * without the required key. RLS/RPC policies remain the enforcement layer —
 * these helpers only decide which page/action error the caller sees. (The
 * `(admin)` layout guard is deliberately fail-open for the same reason.)
 *
 * SERVER-ONLY: lives under `$lib/server`.
 */

/** Shown whenever the permission check itself could not be performed. */
export const PERMISSIONS_UNAVAILABLE_MESSAGE =
	'Could not verify your permissions because the server is temporarily unavailable. Please retry.';

/** Result of reading the caller's effective permission keys. */
export type PermissionCheck =
	{ status: 'verified'; permissions: string[] } | { status: 'unavailable'; error: unknown };

/** Verdict for a single permission key. */
export type PermissionVerdict = 'granted' | 'denied' | 'unavailable';

/**
 * Reads the caller's effective permission keys.
 *
 * Returns `unavailable` (never `verified`) when the RPC could not be reached,
 * so callers cannot mistake a failed check for an empty grant set. A *successful*
 * check that returned no rows still resolves as `verified` with `[]` — that is
 * a real denial and must fail closed.
 */
export async function verifyPermissions(supabase: SupabaseClient): Promise<PermissionCheck> {
	const { data, error } = await supabase.schema('api').rpc('get_my_permissions');

	if (error) {
		console.error('Failed to load user permissions:', error);
		return { status: 'unavailable', error };
	}

	return { status: 'verified', permissions: data ?? [] };
}

/**
 * Verdict for one permission key. Never reports a failed check as `denied`.
 *
 * Usage:
 * ```ts
 * const verdict = await verifyPermission(supabase, 'users.edit');
 * if (verdict === 'unavailable') return fail(503, { error: PERMISSIONS_UNAVAILABLE_MESSAGE });
 * if (verdict === 'denied') return fail(403, { error: 'You do not have permission to edit users.' });
 * ```
 */
export async function verifyPermission(
	supabase: SupabaseClient,
	key: PermissionKey
): Promise<PermissionVerdict> {
	const check = await verifyPermissions(supabase);
	if (check.status === 'unavailable') return 'unavailable';
	return hasPermission(check.permissions, key) ? 'granted' : 'denied';
}
