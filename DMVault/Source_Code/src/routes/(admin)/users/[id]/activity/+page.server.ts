import type { PageServerLoad } from './$types';
import { fetchUserActivity } from '$lib/server/queries/users';
import { groupUserActivity } from '$lib/features/users/profile';

/**
 * Activity & Audit Log tab: the target's own audit trail (their actions as
 * actor). Skipped entirely when the viewer lacks audit_logs.view, the UI
 * renders a locked state instead of a misleading empty feed.
 */
export const load = (async ({ params, parent, locals: { supabase } }) => {
	const { can } = await parent();

	const activity = can.viewActivity
		? groupUserActivity(await fetchUserActivity(supabase, params.id, 100))
		: null;

	return { activity };
}) satisfies PageServerLoad;
