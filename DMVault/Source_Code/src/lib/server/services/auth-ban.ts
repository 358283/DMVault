import { createServiceClient } from '$lib/server/supabase/admin';

/** Supabase's documented "permanent" ban duration (100 years). */
export const AUTH_BAN_DURATION = '876000h';

/**
 * Mirrors `private.user_profiles.is_active` into GoTrue's `banned_until` flag.
 *
 * The profile row is the app's source of truth (hooks + RLS gate enforce it).
 * This is the defense-in-depth layer that also refuses a direct GoTrue sign-in
 * or refresh-token grant for an archived account.
 *
 * Best-effort: a failed Auth-server call is logged, never turned into a failed
 * archive/restore. The status can be re-synced by running the action again
 * (archive → restore for a stale ban, restore → archive for a stale unban).
 */
export async function setAuthAccountBanned(userId: string, banned: boolean): Promise<void> {
	try {
		const { error } = await createServiceClient().auth.admin.updateUserById(userId, {
			ban_duration: banned ? AUTH_BAN_DURATION : 'none'
		});

		if (error) {
			console.error(`Failed to ${banned ? 'ban' : 'unban'} auth user ${userId}: ${error.message}`);
		}
	} catch (error) {
		// supabase-js rethrows transport failures (a fetch error is not an
		// AuthError), so the action's DB write must still be reported as success.
		console.error(`Failed to ${banned ? 'ban' : 'unban'} auth user ${userId}:`, error);
	}
}
