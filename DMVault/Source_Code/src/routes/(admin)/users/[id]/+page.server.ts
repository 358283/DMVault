import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
	UpdateUserSchema,
	getUserDisplayName,
	type RoleWithPermissions
} from '$lib/features/users/types';
import {
	buildUserEditData,
	canGovernTarget,
	computeUserChanges,
	groupUserActivity,
	roleGovernanceDenial
} from '$lib/features/users/profile';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import {
	fetchRolesWithPermissions,
	fetchUserActivity,
	fetchUserProfileDetail,
	isRootUser
} from '$lib/server/queries/users';
import { setAuthAccountBanned } from '$lib/server/services/auth-ban';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	GOVERNANCE_STEP_UP_DENIAL,
	hasFreshGovernanceStepUp
} from '$lib/server/services/governance';
import { formatName } from '$lib/utils/formatter';
import { firstMarkupField } from '$lib/utils/input-injection';

const UserIdSchema = z.uuid();

/** Caller display name for audit entries (falls back to the session email). */
async function resolveActorName(
	supabase: SupabaseClient,
	fallbackEmail: string | undefined
): Promise<{ name: string; role: string }> {
	const { data: actorRows } = await supabase.schema('api').rpc('get_my_profile');
	const actor = Array.isArray(actorRows) ? actorRows[0] : actorRows;
	return {
		name: actor
			? formatName(actor.first_name ?? '', actor.middle_name, actor.last_name ?? '')
			: (fallbackEmail ?? 'Unknown'),
		role: (actor?.role as string | undefined) ?? ''
	};
}

function clientIp(getClientAddress: () => string): string {
	const ip = getClientAddress();
	return ip === '::1' ? '127.0.0.1' : ip;
}

export const load = (async ({ params, parent, locals: { supabase } }) => {
	const { target, can } = await parent();

	// Role options for the edit form's Select. fetchRolesWithPermissions is
	// gated by users.create; users.edit holders without it fall back to the
	// target's current role only (they can't reassign roles anyway unless
	// they are System Admins, who hold every permission).
	let availableRoles: string[] = [target.role];
	try {
		const roles: RoleWithPermissions[] = await fetchRolesWithPermissions(supabase);
		if (roles.length > 0) availableRoles = roles.map((r) => r.name);
	} catch {
		// Fall back to current-role-only (documented above).
	}

	// Security summary: the target's own activity. RLS returns zero rows
	// without audit_logs.view, checked first so the UI can show a locked
	// state instead of a misleading empty feed.
	const activity = can.viewActivity
		? groupUserActivity(await fetchUserActivity(supabase, params.id))
		: null;

	return { availableRoles, activity };
}) satisfies PageServerLoad;

export const actions = {
	/**
	 * Saves profile edits. users.edit gate + strict zod (mass-assignment
	 * guard) + server-computed audit diff. Role rules (user decision):
	 * only System Admins may change ANY user's role, and a System Admin can
	 * never change their OWN role (self-demotion lockout guard). Status
	 * changes here are same-account; the dedicated setUserStatus action
	 * carries the self-archive guard.
	 */
	saveUser: async ({
		params,
		request,
		cookies,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { saveError: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'users.edit');
		if (verdict === 'unavailable') {
			return fail(503, { saveError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { saveError: 'You do not have permission to edit users.' });
		}

		const userId = UserIdSchema.safeParse(params.id);
		if (!userId.success) return fail(404, { saveError: 'User not found.' });

		const formData = await request.formData();
		let rawPayload: unknown;
		try {
			rawPayload = JSON.parse(String(formData.get('payload') ?? ''));
		} catch {
			return fail(400, { saveError: 'Invalid update payload format.' });
		}

		const parsedPayload = UpdateUserSchema.safeParse(rawPayload);
		if (!parsedPayload.success) {
			const issue = parsedPayload.error.issues[0];
			const field = issue?.path.join('.') || 'payload';
			return fail(400, { saveError: `Invalid ${field}: ${issue?.message ?? 'invalid value'}` });
		}
		const payload = parsedPayload.data;

		const target = await fetchUserProfileDetail(supabase, userId.data);
		if (!target) return fail(404, { saveError: 'User not found.' });

		const actor = await resolveActorName(supabase, session.user.email);
		const ipAddress = clientIp(getClientAddress);

		// Reject HTML/script markup before any database write (defense-in-depth on
		// top of Svelte auto-escaping); mirrors the account/settings, client,
		// application, users/add and invoices guards.
		const markupFields: Array<[string, string]> = [
			['first_name', payload.first_name],
			['middle_name', payload.middle_name ?? ''],
			['last_name', payload.last_name],
			['contact_number', payload.contact_number ?? ''],
			['address', payload.address ?? '']
		];
		const markup = firstMarkupField(markupFields);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actor.name} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, { saveError: `"${markup.field}" contains disallowed HTML/script content.` });
		}

		// Governance rules (D9/I10): role changes are target-role aware and a
		// System Admin's status is Root-only. Status reaches saveUser only via
		// the same-account Account Status select; the DB BEFORE UPDATE trigger
		// is the second line of enforcement. RC-3/I5 additionally requires a
		// fresh step-up when Root demotes or archives a System Admin here.
		let governanceEventType: 'Root Demoted Account' | 'Root Archived Account' | null = null;

		if (payload.role !== target.role || payload.is_active !== target.is_active) {
			const isRoot = await isRootUser(supabase);
			const viewer = { id: session.user.id, role: actor.role, isRoot };
			const targetView = { id: target.user_id, role: target.role };

			if (payload.role !== target.role && !canGovernTarget(viewer, targetView)) {
				return fail(403, { saveError: roleGovernanceDenial(viewer, targetView) });
			}
			if (payload.is_active !== target.is_active && target.role === 'System Admin' && !isRoot) {
				return fail(403, {
					saveError: payload.is_active
						? 'Only the Root account can restore a System Admin.'
						: 'Only the Root account can archive a System Admin.'
				});
			}

			const demoting = target.role === 'System Admin' && payload.role !== target.role;
			const archiving =
				target.role === 'System Admin' && target.is_active && payload.is_active === false;
			if ((demoting || archiving) && !hasFreshGovernanceStepUp(session.user.id, cookies)) {
				return fail(403, { saveError: GOVERNANCE_STEP_UP_DENIAL });
			}
			if (demoting) governanceEventType = 'Root Demoted Account';
			else if (archiving) governanceEventType = 'Root Archived Account';
		}

		const changes = computeUserChanges(buildUserEditData(target), {
			first_name: payload.first_name,
			last_name: payload.last_name,
			middle_name: payload.middle_name ?? '',
			role: payload.role,
			contact_number: payload.contact_number ?? '',
			address: payload.address ?? '',
			is_active: payload.is_active
		});

		if (!changes) {
			return { success: true, changed: false };
		}

		// Profile writes go through `api.update_user_profile`, NOT the
		// `api.user_profiles` view: that view filters `WHERE is_active = true`,
		// so an UPDATE through it can never reach an archived row — editing an
		// archived account matched zero rows and still returned success. The RPC
		// writes private.user_profiles directly (users.edit guard + the
		// governance trigger) and returns the affected-row count.
		const { data: changedRows, error: updateError } = await supabase
			.schema('api')
			.rpc('update_user_profile', {
				p_user_id: userId.data,
				p_first_name: payload.first_name,
				p_middle_name: payload.middle_name,
				p_last_name: payload.last_name,
				p_role: payload.role,
				p_contact_number: payload.contact_number,
				p_address: payload.address,
				p_is_active: payload.is_active
			});

		if (updateError) {
			console.error('Save user error:', updateError);
			return fail(500, { saveError: 'Failed to save user changes.' });
		}

		// Zero rows means the target vanished between the read and the write.
		// Never log success on a no-op.
		if (!changedRows) return fail(404, { saveError: 'User not found.' });

		// Keep GoTrue's ban flag in sync when the Account Status select changed.
		// Best-effort: the DB is authoritative and the hooks/RLS layers still
		// block, so a failure is logged by the helper rather than failing the edit.
		if (payload.is_active !== target.is_active) {
			await setAuthAccountBanned(userId.data, !payload.is_active);
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actor.name} edited account ${getUserDisplayName(target)} (${target.email ?? userId.data})`,
			changes,
			severityLevel: governanceEventType ? 'warning' : 'notice',
			ipAddress,
			eventType: governanceEventType ?? 'Edited Account'
		});

		return { success: true, changed: true };
	},

	/**
	 * Archives or restores the account via the actions toolbar button.
	 * users.archive gate; an admin can never archive their OWN account
	 * (lockout guard). Audit-logged, the legacy system archived silently.
	 */
	setUserStatus: async ({
		params,
		request,
		cookies,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { statusError: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'users.archive');
		if (verdict === 'unavailable') {
			return fail(503, { statusError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { statusError: 'You do not have permission to archive users.' });
		}

		const userId = UserIdSchema.safeParse(params.id);
		if (!userId.success) return fail(404, { statusError: 'User not found.' });
		if (userId.data === session.user.id) {
			return fail(400, { statusError: 'You cannot archive your own account.' });
		}

		const formData = await request.formData();
		const parsedStatus = z.enum(['active', 'archived']).safeParse(formData.get('status'));
		if (!parsedStatus.success) return fail(400, { statusError: 'Invalid status.' });
		const isActive = parsedStatus.data === 'active';

		const target = await fetchUserProfileDetail(supabase, userId.data);
		if (!target) return fail(404, { statusError: 'User not found.' });

		// System Admin immunity (D9/I10): only Root may change a System
		// Admin's status (archive or restore).
		const isSystemAdmin = target.role === 'System Admin';
		if (isSystemAdmin) {
			if (!(await isRootUser(supabase))) {
				return fail(403, {
					statusError: isActive
						? 'Only the Root account can restore a System Admin.'
						: 'Only the Root account can archive a System Admin.'
				});
			}
			// RC-3/I5: Root ARCHIVING a System Admin needs a fresh step-up.
			// Restore is not a demote/remove action, so it is not gated.
			if (!isActive && !hasFreshGovernanceStepUp(session.user.id, cookies)) {
				return fail(403, { statusError: GOVERNANCE_STEP_UP_DENIAL });
			}
		}

		if (target.is_active === isActive) {
			return { success: true, changed: false };
		}

		// Status writes go through `api.set_user_status`, NOT the
		// `api.user_profiles` view: that view filters `WHERE is_active = true`,
		// so an UPDATE through it can never reach an archived row — restoring
		// matched zero rows and still returned success. The RPC writes
		// private.user_profiles directly (users.archive guard + the governance
		// trigger) and returns the affected-row count.
		const { data: changedRows, error: updateError } = await supabase
			.schema('api')
			.rpc('set_user_status', { p_user_id: userId.data, p_is_active: isActive });

		if (updateError) {
			console.error('Set user status error:', updateError);
			return fail(500, {
				statusError: `Failed to ${isActive ? 'restore' : 'archive'} the account.`
			});
		}

		// Zero rows means the target vanished between the read and the write.
		// Never log success on a no-op.
		if (!changedRows) return fail(404, { statusError: 'User not found.' });

		// Mirror the profile flag into GoTrue so a direct sign-in/refresh is
		// refused too. Best-effort: the DB is authoritative, the hooks check the
		// profile, and the RLS has_permission gate denies an inactive account.
		await setAuthAccountBanned(userId.data, !isActive);

		const actor = await resolveActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actor.name} ${isActive ? 'restored' : 'archived'} account ${getUserDisplayName(target)} (${target.email ?? userId.data})`,
			severityLevel: isActive ? 'notice' : 'warning',
			ipAddress: clientIp(getClientAddress),
			eventType: isActive
				? 'Restored Account'
				: isSystemAdmin
					? 'Root Archived Account'
					: 'Archived Account',
			changes: {
				'Account Status': {
					old: target.is_active ? 'Active' : 'Archived',
					new: isActive ? 'Active' : 'Archived'
				}
			}
		});

		return { success: true, changed: true };
	}
} satisfies Actions;
