import type { PageServerLoad } from './$types';
import { fetchUserTeamCases } from '$lib/server/queries/users';
import { isCaseBearingRole } from '$lib/features/users/profile';

/**
 * Assigned Client Cases: applications whose team matches the target's role.
 * RLS does the scoping, a viewer without applications.view (or outside the
 * team) sees only what their own access allows.
 */
export const load = (async ({ parent, locals: { supabase } }) => {
	const { target, can } = await parent();

	const caseBearing = isCaseBearingRole(target.role);
	const cases = can.viewCases && caseBearing ? await fetchUserTeamCases(supabase, target.role) : [];

	return { cases, caseBearing };
}) satisfies PageServerLoad;
