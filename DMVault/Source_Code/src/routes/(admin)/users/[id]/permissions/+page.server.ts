import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
	CreateRoleSchema,
	DeleteRoleSchema,
	SaveOverridesSchema,
	SaveRolePresetSchema,
	computeGrantDiff,
	getUserDisplayName,
	type GrantDiff,
	type PermissionCatalogItem
} from '$lib/features/users/types';
import {
	fetchAccessRoles,
	fetchPermissionCatalog,
	fetchUserAccess,
	fetchUsers
} from '$lib/server/queries/users';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { formatName } from '$lib/utils/formatter';
import { firstMarkupField } from '$lib/utils/input-injection';

/** Route param must be a UUID, no number fallback, no existence leak. */
const UserIdSchema = z.uuid();

/** Actor display name for audit entries (falls back to the session email). */
async function resolveActorName(
	supabase: SupabaseClient,
	fallbackEmail: string | undefined
): Promise<string> {
	const { data: actorRows } = await supabase.schema('api').rpc('get_my_profile');
	const actor = Array.isArray(actorRows) ? actorRows[0] : actorRows;
	return actor
		? formatName(actor.first_name ?? '', actor.middle_name, actor.last_name ?? '')
		: (fallbackEmail ?? 'Unknown');
}

function clientIp(getClientAddress: () => string): string {
	const ip = getClientAddress();
	return ip === '::1' ? '127.0.0.1' : ip;
}

/** Maps ids to permission keys for human-readable audit change entries. */
function keysFor(catalog: readonly PermissionCatalogItem[], ids: readonly string[]): string[] {
	const byId = new Map(catalog.map((p) => [p.permission_id, p.key]));
	return ids.map((id) => byId.get(id) ?? id);
}

/** Audit `changes` payload shared by override + preset saves. */
function auditChanges(
	catalog: readonly PermissionCatalogItem[],
	diff: GrantDiff,
	note: string
): Record<string, { old: unknown; new: unknown }> {
	return {
		granted: { old: null, new: keysFor(catalog, diff.added) },
		revoked: { old: keysFor(catalog, diff.removed), new: null },
		...(note ? { note: { old: null, new: note } } : {})
	};
}

export const load = (async ({ params, depends, locals: { supabase } }) => {
	depends('db:user-access');

	const verdict = await verifyPermission(supabase, 'permissions.manage');
	if (verdict === 'unavailable') error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);
	if (verdict === 'denied') error(403, 'You do not have permission to manage permissions.');

	const userId = UserIdSchema.safeParse(params.id);
	if (!userId.success) error(404, 'User not found.');

	const [target, catalog, accessRoles] = await Promise.all([
		fetchUserAccess(supabase, userId.data),
		fetchPermissionCatalog(supabase),
		fetchAccessRoles(supabase)
	]);

	if (!target) error(404, 'User not found.');

	return {
		target,
		catalog,
		roles: accessRoles.roles,
		rolePermissionMap: accessRoles.rolePermissionMap
	};
}) satisfies PageServerLoad;

export const actions = {
	/**
	 * Replaces the target user's direct permission overrides with the submitted
	 * set. Overrides are ADDITIVE on top of the role preset (has_permission
	 * falls back to role grants), inherited grants are never stored here.
	 * Server-side diff: only removed rows are deleted and only new rows are
	 * inserted, so untouched grants keep their granted_at/granted_by.
	 */
	saveOverrides: async ({
		params,
		request,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { action: 'saveOverrides', error: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'permissions.manage');
		if (verdict === 'unavailable') {
			return fail(503, {
				action: 'saveOverrides',
				error: PERMISSIONS_UNAVAILABLE_MESSAGE
			});
		}
		if (verdict === 'denied') {
			return fail(403, {
				action: 'saveOverrides',
				error: 'You do not have permission to manage permissions.'
			});
		}

		const userId = UserIdSchema.safeParse(params.id);
		if (!userId.success) return fail(404, { action: 'saveOverrides', error: 'User not found.' });

		const target = await fetchUserAccess(supabase, userId.data);
		if (!target) return fail(404, { action: 'saveOverrides', error: 'User not found.' });
		if (target.role === 'System Admin') {
			return fail(400, {
				action: 'saveOverrides',
				error: 'System Admin accounts always have full access. Overrides are unnecessary.'
			});
		}

		const formData = await request.formData();
		let rawPayload: unknown;
		try {
			rawPayload = JSON.parse(formData.get('payload')?.toString() ?? '');
		} catch {
			return fail(400, { action: 'saveOverrides', error: 'Invalid permission data.' });
		}
		const parsed = SaveOverridesSchema.safeParse(rawPayload);
		if (!parsed.success) {
			return fail(400, { action: 'saveOverrides', error: 'Invalid permission data.' });
		}

		const actorName = await resolveActorName(supabase, session.user.email);
		const ipAddress = clientIp(getClientAddress);

		const markup = firstMarkupField([['note', parsed.data.note]]);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actorName} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, {
				action: 'saveOverrides',
				error: `"${markup.field}" contains disallowed HTML/script content.`
			});
		}

		const catalog = await fetchPermissionCatalog(supabase);
		const catalogIds = new Set(catalog.map((p) => p.permission_id));
		const submitted = [...new Set(parsed.data.permission_ids)];
		if (submitted.some((id) => !catalogIds.has(id))) {
			return fail(400, { action: 'saveOverrides', error: 'Unknown permission in submission.' });
		}

		const diff = computeGrantDiff(target.override_ids, submitted);
		if (diff.added.length === 0 && diff.removed.length === 0) {
			return { action: 'saveOverrides', success: true, changed: false };
		}

		// RLS-enforced writes via the caller's own client (permissions.manage).
		if (diff.removed.length > 0) {
			const { error: deleteError } = await supabase
				.schema('api')
				.from('user_permissions')
				.delete()
				.eq('user_id', target.user_id)
				.in('permission_id', diff.removed);
			if (deleteError) {
				console.error('Failed to delete user overrides:', deleteError);
				return fail(500, { action: 'saveOverrides', error: 'Failed to save permissions.' });
			}
		}
		if (diff.added.length > 0) {
			const { error: insertError } = await supabase
				.schema('api')
				.from('user_permissions')
				.insert(
					diff.added.map((permission_id) => ({
						user_id: target.user_id,
						permission_id,
						granted_by: session.user.id
					}))
				);
			if (insertError) {
				console.error('Failed to insert user overrides:', insertError);
				return fail(500, { action: 'saveOverrides', error: 'Failed to save permissions.' });
			}
		}

		const targetName = getUserDisplayName(target);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} updated permission overrides for user "${targetName}" (+${diff.added.length} granted, −${diff.removed.length} revoked)`,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Edited Account',
			changes: auditChanges(catalog, diff, parsed.data.note)
		});

		return { action: 'saveOverrides', success: true, changed: true };
	},

	/**
	 * Replaces a role's preset permissions. Takes effect instantly for every
	 * user holding the role via has_permission's role fallback, deliberately
	 * NO user_permissions sync (filechain's stale-grant bug class).
	 */
	saveRolePreset: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { action: 'saveRolePreset', error: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'permissions.manage');
		if (verdict === 'unavailable') {
			return fail(503, {
				action: 'saveRolePreset',
				error: PERMISSIONS_UNAVAILABLE_MESSAGE
			});
		}
		if (verdict === 'denied') {
			return fail(403, {
				action: 'saveRolePreset',
				error: 'You do not have permission to manage permissions.'
			});
		}

		const formData = await request.formData();
		let rawPayload: unknown;
		try {
			rawPayload = JSON.parse(formData.get('payload')?.toString() ?? '');
		} catch {
			return fail(400, { action: 'saveRolePreset', error: 'Invalid permission data.' });
		}
		const parsed = SaveRolePresetSchema.safeParse(rawPayload);
		if (!parsed.success) {
			return fail(400, { action: 'saveRolePreset', error: 'Invalid permission data.' });
		}

		const actorName = await resolveActorName(supabase, session.user.email);
		const ipAddress = clientIp(getClientAddress);

		const markup = firstMarkupField([['note', parsed.data.note]]);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actorName} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, {
				action: 'saveRolePreset',
				error: `"${markup.field}" contains disallowed HTML/script content.`
			});
		}

		if (parsed.data.role === 'System Admin') {
			return fail(403, {
				action: 'saveRolePreset',
				error: 'System Admin permissions cannot be modified.'
			});
		}

		const [{ roles, rolePermissionMap }, catalog] = await Promise.all([
			fetchAccessRoles(supabase),
			fetchPermissionCatalog(supabase)
		]);
		if (!roles.some((r) => r.name === parsed.data.role)) {
			return fail(400, { action: 'saveRolePreset', error: 'The selected role no longer exists.' });
		}

		const catalogIds = new Set(catalog.map((p) => p.permission_id));
		const submitted = [...new Set(parsed.data.permission_ids)];
		if (submitted.some((id) => !catalogIds.has(id))) {
			return fail(400, { action: 'saveRolePreset', error: 'Unknown permission in submission.' });
		}

		const diff = computeGrantDiff(rolePermissionMap[parsed.data.role] ?? [], submitted);
		if (diff.added.length === 0 && diff.removed.length === 0) {
			return { action: 'saveRolePreset', success: true, changed: false };
		}

		if (diff.removed.length > 0) {
			const { error: deleteError } = await supabase
				.schema('api')
				.from('role_permissions')
				.delete()
				.eq('role', parsed.data.role)
				.in('permission_id', diff.removed);
			if (deleteError) {
				console.error('Failed to delete role permissions:', deleteError);
				return fail(500, { action: 'saveRolePreset', error: 'Failed to save the preset.' });
			}
		}
		if (diff.added.length > 0) {
			const { error: insertError } = await supabase
				.schema('api')
				.from('role_permissions')
				.insert(
					diff.added.map((permission_id) => ({
						role: parsed.data.role,
						permission_id,
						granted_by: session.user.id
					}))
				);
			if (insertError) {
				console.error('Failed to insert role permissions:', insertError);
				return fail(500, { action: 'saveRolePreset', error: 'Failed to save the preset.' });
			}
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} updated permissions preset for role "${parsed.data.role}" (+${diff.added.length} granted, −${diff.removed.length} revoked)`,
			severityLevel: 'warning',
			ipAddress,
			eventType: 'Edited Account',
			changes: auditChanges(catalog, diff, parsed.data.note)
		});

		return { action: 'saveRolePreset', success: true, changed: true };
	},

	/** Creates a custom (non-system) role. Preset starts empty. */
	createRole: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { action: 'createRole', error: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'permissions.manage');
		if (verdict === 'unavailable') {
			return fail(503, {
				action: 'createRole',
				error: PERMISSIONS_UNAVAILABLE_MESSAGE
			});
		}
		if (verdict === 'denied') {
			return fail(403, {
				action: 'createRole',
				error: 'You do not have permission to manage permissions.'
			});
		}

		const formData = await request.formData();
		const parsed = CreateRoleSchema.safeParse({
			name: formData.get('name')?.toString(),
			description: formData.get('description')?.toString()
		});
		if (!parsed.success) {
			return fail(400, {
				action: 'createRole',
				error: parsed.error.issues[0]?.message ?? 'Invalid role data.'
			});
		}

		const actorName = await resolveActorName(supabase, session.user.email);
		const ipAddress = clientIp(getClientAddress);

		// Reject HTML/script markup before any database write (defense-in-depth on
		// top of Svelte auto-escaping).
		const markup = firstMarkupField([
			['name', parsed.data.name],
			['description', parsed.data.description]
		]);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actorName} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, {
				action: 'createRole',
				error: `"${markup.field}" contains disallowed HTML/script content.`
			});
		}

		// Friendly duplicate check (name is CITEXT-free text UNIQUE, compare
		// case-insensitively; the DB unique index is the backstop).
		const { roles } = await fetchAccessRoles(supabase);
		if (roles.some((r) => r.name.toLowerCase() === parsed.data.name.toLowerCase())) {
			return fail(400, { action: 'createRole', error: 'A role with this name already exists.' });
		}

		const { error: insertError } = await supabase
			.schema('api')
			.from('roles')
			.insert({
				name: parsed.data.name,
				description: parsed.data.description || null
			});

		if (insertError) {
			console.error('Failed to create role:', insertError);
			if (insertError.code === '23505') {
				return fail(400, { action: 'createRole', error: 'A role with this name already exists.' });
			}
			return fail(500, { action: 'createRole', error: 'Failed to create role.' });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} created new role "${parsed.data.name}"`,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Edited Account'
		});

		return { action: 'createRole', success: true };
	},

	/**
	 * Deletes a custom role. Enforcement layers: app checks (not system, no
	 * assigned users) → RLS roles_delete (is_system = false, permissions.manage)
	 * → FK ON DELETE RESTRICT on user_profiles.role (in-use backstop).
	 * role_permissions rows cascade with the role.
	 */
	deleteRole: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { action: 'deleteRole', error: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'permissions.manage');
		if (verdict === 'unavailable') {
			return fail(503, {
				action: 'deleteRole',
				error: PERMISSIONS_UNAVAILABLE_MESSAGE
			});
		}
		if (verdict === 'denied') {
			return fail(403, {
				action: 'deleteRole',
				error: 'You do not have permission to manage permissions.'
			});
		}

		const formData = await request.formData();
		const parsed = DeleteRoleSchema.safeParse({ role: formData.get('role')?.toString() });
		if (!parsed.success) {
			return fail(400, { action: 'deleteRole', error: 'Invalid role data.' });
		}

		const { roles } = await fetchAccessRoles(supabase);
		const role = roles.find((r) => r.name === parsed.data.role);
		if (!role) return fail(400, { action: 'deleteRole', error: 'Role not found.' });
		if (role.is_system) {
			return fail(403, { action: 'deleteRole', error: 'System roles cannot be deleted.' });
		}

		// list_users includes archived accounts (unlike the api.user_profiles
		// view), so the count covers every profile that could FK-block the delete.
		const users = await fetchUsers(supabase);
		const assigned = users.filter((u) => u.role === role.name).length;
		if (assigned > 0) {
			return fail(400, {
				action: 'deleteRole',
				error: `Cannot delete role "${role.name}": ${assigned} user(s) are assigned to it.`
			});
		}

		const { error: deleteError } = await supabase
			.schema('api')
			.from('roles')
			.delete()
			.eq('name', role.name);

		if (deleteError) {
			console.error('Failed to delete role:', deleteError);
			if (deleteError.code === '23503') {
				return fail(400, {
					action: 'deleteRole',
					error: `Cannot delete role "${role.name}": users are still assigned to it.`
				});
			}
			return fail(500, { action: 'deleteRole', error: 'Failed to delete role.' });
		}

		const actorName = await resolveActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} deleted role "${role.name}"`,
			severityLevel: 'warning',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Edited Account'
		});

		return { action: 'deleteRole', success: true };
	}
} satisfies Actions;
