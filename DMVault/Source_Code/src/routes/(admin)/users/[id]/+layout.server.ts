import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { LayoutServerLoad } from './$types';
import { hasPermission } from '$lib/constants/permissions';
import { fetchUserProfileDetail, isRootUser } from '$lib/server/queries/users';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermissions
} from '$lib/server/services/permissions';

const UserIdSchema = z.uuid();

/**
 * Shared shell for every /users/[id]/* tab: the target profile (users.view
 * gate), the viewer's role + capability flags, and the available roles for
 * the edit form's role Select. Child pages layer their own data on top.
 */
export const load = (async ({ params, depends, locals: { supabase, safeGetSession } }) => {
	depends('db:user-profile');

	const { session } = await safeGetSession();
	if (!session) error(401, 'Unauthorized');

	const check = await verifyPermissions(supabase);
	if (check.status === 'unavailable') error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);
	const granted = check.permissions;
	if (!hasPermission(granted, 'users.view')) {
		error(403, 'You do not have permission to view users.');
	}

	const userId = UserIdSchema.safeParse(params.id);
	if (!userId.success) error(404, 'User not found.');

	const target = await fetchUserProfileDetail(supabase, userId.data);
	if (!target) error(404, 'User not found.');

	const { data: viewerRows } = await supabase.schema('api').rpc('get_my_profile');
	const viewer = Array.isArray(viewerRows) ? viewerRows[0] : viewerRows;

	return {
		target,
		viewer: {
			id: session.user.id,
			role: (viewer?.role as string | undefined) ?? '',
			isRoot: await isRootUser(supabase)
		},
		can: {
			edit: hasPermission(granted, 'users.edit'),
			archive: hasPermission(granted, 'users.archive'),
			managePermissions: hasPermission(granted, 'permissions.manage'),
			viewActivity: hasPermission(granted, 'audit_logs.view'),
			viewCases: hasPermission(granted, 'applications.view')
		}
	};
}) satisfies LayoutServerLoad;
