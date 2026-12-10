import type { SupabaseClient } from '@supabase/supabase-js';
import type { UserProfile } from '$lib/features/auth/types';
import { formatSupabaseError } from '$lib/server/supabase/transport';

/**
 * Verdict for the signed-in account's lifecycle state.
 *
 * - `active` - the profile exists and `is_active = true`.
 * - `archived` - the profile exists and `is_active = false`, or the profile row
 *   is missing entirely (an anomaly, treated as blocked rather than active).
 * - `unavailable` - the lookup itself failed (transport/PostgREST blip), so no
 *   authorization decision can be made from the result.
 */
export type AccountStatus = 'active' | 'archived' | 'unavailable';

export interface AccountState {
	status: AccountStatus;
	profile: UserProfile | null;
}

/**
 * Reads the caller's own profile through `api.get_my_profile` (SECURITY
 * INVOKER, own-row RLS). Unlike the `api.user_profiles` view it is NOT filtered
 * by `is_active`, so an archived session can be detected instead of silently
 * disappearing from the result.
 *
 * `unavailable` is deliberately distinct from `archived`: a transport failure
 * is not evidence that the account was archived. Callers treat it as "unknown"
 * (fail open and log) while the GoTrue ban and the RLS `has_permission` gate
 * remain the enforcement layers.
 */
export async function getAccountStatus(supabase: SupabaseClient): Promise<AccountState> {
	const { data, error } = await supabase
		.schema('api')
		.rpc('get_my_profile')
		.maybeSingle<UserProfile>();

	if (error) {
		console.error(`Failed to verify account status: ${formatSupabaseError(error)}`);
		return { status: 'unavailable', profile: null };
	}

	if (!data) {
		return { status: 'archived', profile: null };
	}

	return {
		status: data.is_active ? 'active' : 'archived',
		profile: data
	};
}
