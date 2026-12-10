import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
	applyUserQuery,
	fetchRolesWithPermissions,
	fetchUserProfileDetail,
	fetchUsers,
	isRootUser,
	parseUserQuery,
	PAGE_SIZE
} from '$lib/server/queries/users';
import { canGovernTarget, roleGovernanceDenial } from '$lib/features/users/profile';
import { getUserDisplayName, getUserStatus } from '$lib/features/users/types';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { createServiceClient } from '$lib/server/supabase/admin';
import { setAuthAccountBanned } from '$lib/server/services/auth-ban';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	GOVERNANCE_STEP_UP_DENIAL,
	hasFreshGovernanceStepUp
} from '$lib/server/services/governance';
import { sendInviteEmail, sendPasswordResetEmail } from '$lib/server/services/email';
import { formatName } from '$lib/utils/formatter';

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

export const load = (async ({ url, depends, locals: { supabase } }) => {
	depends('db:user-profiles');

	const params = parseUserQuery(url.searchParams);

	try {
		const allUsers = await fetchUsers(supabase);
		const page = applyUserQuery(allUsers, params);
		const roles = [...new Set(allUsers.map((user) => user.role))].sort((a, b) =>
			a.localeCompare(b)
		);

		// Full role catalog for the Change Role dialog. list_roles_with_permissions
		// is gated by users.create; callers without it fall back to the roles
		// observed in the directory (they can't reassign roles anyway, only
		// System Admins may, and they hold every permission).
		let availableRoles = roles;
		try {
			const catalog = await fetchRolesWithPermissions(supabase);
			if (catalog.length > 0) availableRoles = catalog.map((role) => role.name);
		} catch {
			// Fall back to directory-observed roles (documented above).
		}

		return {
			users: page.users,
			pagination: {
				page: params.page,
				pageCount: page.pageCount,
				totalCount: page.totalCount,
				pageSize: PAGE_SIZE
			},
			filters: params,
			roles,
			availableRoles,
			isRoot: await isRootUser(supabase),
			error: null
		};
	} catch {
		return {
			users: [],
			pagination: { page: 1, pageCount: 1, totalCount: 0, pageSize: PAGE_SIZE },
			filters: params,
			roles: [],
			availableRoles: [],
			isRoot: false,
			error:
				'We encountered an error while fetching data. The server might be temporarily unavailable. Please refresh the page.'
		};
	}
}) satisfies PageServerLoad;

export const actions = {
	/**
	 * Archives or restores the account from the row dropdown. users.archive
	 * gate; an admin can never archive their OWN account (lockout guard).
	 * Audit-logged, mirrors the profile page's setUserStatus action.
	 */
	setUserStatus: async ({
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

		const formData = await request.formData();
		const userId = UserIdSchema.safeParse(formData.get('user_id'));
		if (!userId.success) return fail(400, { statusError: 'A valid user ID is required.' });
		if (userId.data === session.user.id) {
			return fail(400, { statusError: 'You cannot archive your own account.' });
		}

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
	},

	/**
	 * Changes the account's role from the row dropdown. users.edit gate plus
	 * the role rules (user decision): only System Admins may change ANY user's
	 * role, and a System Admin can never change their OWN role (self-demotion
	 * lockout guard). Audit-logged with the old → new role diff.
	 */
	changeRole: async ({
		request,
		cookies,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { roleError: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'users.edit');
		if (verdict === 'unavailable') {
			return fail(503, { roleError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { roleError: 'You do not have permission to edit users.' });
		}

		const formData = await request.formData();
		const userId = UserIdSchema.safeParse(formData.get('user_id'));
		if (!userId.success) return fail(400, { roleError: 'A valid user ID is required.' });

		const parsedRole = z.string().trim().min(1).max(50).safeParse(formData.get('role'));
		if (!parsedRole.success) return fail(400, { roleError: 'Please select a valid role.' });
		const nextRole = parsedRole.data;

		const target = await fetchUserProfileDetail(supabase, userId.data);
		if (!target) return fail(404, { roleError: 'User not found.' });

		const actor = await resolveActorName(supabase, session.user.email);
		const viewer = { id: session.user.id, role: actor.role, isRoot: await isRootUser(supabase) };
		const targetView = { id: target.user_id, role: target.role };

		// Governance rules (D9/I10): only Root governs a System Admin target;
		// System Admins govern non-admin roles; never your own account.
		if (!canGovernTarget(viewer, targetView)) {
			return fail(403, { roleError: roleGovernanceDenial(viewer, targetView) });
		}

		if (target.role === nextRole) {
			return { success: true, changed: false };
		}

		// RC-3/I5: Root demoting a System Admin needs a fresh step-up.
		const governingSystemAdmin = viewer.isRoot && target.role === 'System Admin';
		if (governingSystemAdmin && !hasFreshGovernanceStepUp(session.user.id, cookies)) {
			return fail(403, { roleError: GOVERNANCE_STEP_UP_DENIAL });
		}

		// The role must exist; otherwise the profile write fails on the FK.
		let roles;
		try {
			roles = await fetchRolesWithPermissions(supabase);
		} catch {
			return fail(500, { roleError: 'Failed to verify roles. Please try again.' });
		}
		if (!roles.some((role) => role.name === nextRole)) {
			return fail(400, { roleError: 'The selected role no longer exists.' });
		}

		// RLS-enforced write via the caller's own client (users.edit policy).
		const { error: updateError } = await supabase
			.schema('api')
			.from('user_profiles')
			.update({ role: nextRole })
			.eq('user_id', userId.data);

		if (updateError) {
			console.error('Change role error:', updateError);
			return fail(500, { roleError: 'Failed to change the role.' });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actor.name} changed role of ${getUserDisplayName(target)} (${target.email ?? userId.data}) from ${target.role} to ${nextRole}`,
			severityLevel: 'warning',
			ipAddress: clientIp(getClientAddress),
			eventType: governingSystemAdmin ? 'Root Demoted Account' : 'Edited Account',
			changes: { Role: { old: target.role, new: nextRole } }
		});

		return { success: true, changed: true };
	},

	/**
	 * Generates a password recovery link for the account and emails it to the
	 * user via Resend. users.reset_password gate; archived accounts must be
	 * restored first.
	 *
	 * Why generateLink instead of resetPasswordForEmail: the SSR client uses
	 * PKCE, so an emailed `?code=` link can only be exchanged with the code
	 * verifier stored in the INITIATING browser's cookies; the target user
	 * could never complete it. A Supabase-generated action link carries no
	 * client-side verifier (same mechanics as invite links): it lands on
	 * /auth/callback with hash-fragment tokens, then routes to /reset-password
	 * where the recovery-key flow preserves (or rotates) the encryption keys.
	 * We deliver that action link ourselves through Resend instead of handing
	 * it to the admin for manual copy-paste.
	 */
	resetPassword: async ({
		request,
		url,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { resetError: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'users.reset_password');
		if (verdict === 'unavailable') {
			return fail(503, { resetError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { resetError: 'You do not have permission to reset user passwords.' });
		}

		const formData = await request.formData();
		const userId = UserIdSchema.safeParse(formData.get('user_id'));
		if (!userId.success) return fail(400, { resetError: 'A valid user ID is required.' });

		const target = await fetchUserProfileDetail(supabase, userId.data);
		if (!target) return fail(404, { resetError: 'User not found.' });
		if (!target.is_active) {
			return fail(400, {
				resetError: 'This account is archived. Restore it before resetting the password.'
			});
		}
		if (!target.email) {
			return fail(400, { resetError: 'This account has no email address on file.' });
		}

		// Privileged auth-admin operation; the service client is required (no
		// end-user credentials can call auth.admin).
		const admin = createServiceClient();
		const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
			type: 'recovery',
			email: target.email,
			options: { redirectTo: `${url.origin}/auth/callback?type=recovery` }
		});

		const actionLink = linkData?.properties?.action_link;
		if (linkError || !actionLink) {
			console.error('Reset password link error:', linkError);
			return fail(500, {
				resetError: linkError?.message ?? 'Failed to generate the recovery link.'
			});
		}

		// Deliver the link straight to the user's inbox; the admin never sees it.
		const emailResult = await sendPasswordResetEmail({
			to: target.email,
			recipientName: getUserDisplayName(target),
			resetLink: actionLink,
			siteUrl: url.origin
		});
		if (!emailResult.success) {
			return fail(500, {
				resetError: `The recovery link was generated but the email could not be sent: ${emailResult.error}`
			});
		}

		const actor = await resolveActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actor.name} emailed a password reset link to ${getUserDisplayName(target)} (${target.email})`,
			severityLevel: 'warning',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Reset Account Password'
		});

		return { success: true, emailedTo: target.email };
	},

	/**
	 * Resends the account setup invitation to a user whose original invite
	 * link expired or became invalid. users.create gate (invite privilege);
	 * archived accounts must be restored first; only pending invites (no key
	 * bootstrap yet) can be re-invited.
	 *
	 * Why generateLink instead of inviteUserByEmail: generateLink regenerates
	 * the confirmation token (and returns the action link) without the
	 * "already registered" ambiguity of inviteUserByEmail for an existing
	 * auth user — same mechanics as the recovery link above. We deliver the
	 * action link ourselves through Resend, so the admin never sees it.
	 */
	resendInvite: async ({
		request,
		url,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { inviteError: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'users.create');
		if (verdict === 'unavailable') {
			return fail(503, { inviteError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { inviteError: 'You do not have permission to invite users.' });
		}

		const formData = await request.formData();
		const userId = UserIdSchema.safeParse(formData.get('user_id'));
		if (!userId.success) return fail(400, { inviteError: 'A valid user ID is required.' });

		const target = await fetchUserProfileDetail(supabase, userId.data);
		if (!target) return fail(404, { inviteError: 'User not found.' });
		if (!target.is_active) {
			return fail(400, {
				inviteError: 'This account is archived. Restore it before resending the invitation.'
			});
		}
		if (!target.email) {
			return fail(400, { inviteError: 'This account has no email address on file.' });
		}
		// Only pending invites can be re-sent; an account that finished the key
		// bootstrap already has a session path (Reset Password covers it).
		if (getUserStatus(target) !== 'invited') {
			return fail(400, {
				inviteError: 'This account has already completed setup. Use Reset Password instead.'
			});
		}

		// Privileged auth-admin operation; the service client is required (no
		// end-user credentials can call auth.admin).
		const admin = createServiceClient();
		const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
			type: 'invite',
			email: target.email,
			options: { redirectTo: `${url.origin}/auth/callback` }
		});

		const actionLink = linkData?.properties?.action_link;
		if (linkError || !actionLink) {
			console.error('Resend invite link error:', linkError);
			return fail(500, {
				inviteError: linkError?.message ?? 'Failed to generate the invitation link.'
			});
		}

		// Deliver the link straight to the user's inbox; the admin never sees it.
		const emailResult = await sendInviteEmail({
			to: target.email,
			recipientName: getUserDisplayName(target),
			inviteLink: actionLink,
			siteUrl: url.origin
		});
		if (!emailResult.success) {
			return fail(500, {
				inviteError: `The invitation link was generated but the email could not be sent: ${emailResult.error}`
			});
		}

		const actor = await resolveActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actor.name} resent the account invitation to ${getUserDisplayName(target)} (${target.email})`,
			severityLevel: 'notice',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Resent Invitation'
		});

		return { success: true, emailedTo: target.email };
	},

	/**
	 * Permanently deletes an archived user account via the row dropdown.
	 * users.delete gate; an admin can never delete their OWN account (lockout
	 * guard); active accounts must be archived first (two-step safeguard).
	 *
	 * The hard delete cascades auth.users → user_profiles → user_secret,
	 * user_permissions, file_dek, notifications, and email_otp_codes. A
	 * BEFORE DELETE trigger on user_profiles snapshots the author's display
	 * name onto file_metadata, file_ledger, invoices, invoice_payments, and
	 * application_tasks, so the account's work survives, attribution is
	 * preserved, and the FK author columns become NULL.
	 */
	deleteUser: async ({
		request,
		cookies,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { deleteError: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'users.delete');
		if (verdict === 'unavailable') {
			return fail(503, { deleteError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { deleteError: 'You do not have permission to delete users.' });
		}

		const formData = await request.formData();
		const userId = UserIdSchema.safeParse(formData.get('user_id'));
		if (!userId.success) return fail(400, { deleteError: 'A valid user ID is required.' });

		const confirmation = z.literal('DELETE').safeParse(formData.get('confirmation'));
		if (!confirmation.success) {
			return fail(400, { deleteError: 'Type DELETE to confirm permanent deletion.' });
		}

		if (userId.data === session.user.id) {
			return fail(400, { deleteError: 'You cannot delete your own account.' });
		}

		const target = await fetchUserProfileDetail(supabase, userId.data);
		if (!target) return fail(404, { deleteError: 'User not found.' });

		// System Admin immunity (D9/I10): only Root may delete a System Admin.
		const isSystemAdmin = target.role === 'System Admin';
		if (isSystemAdmin) {
			if (!(await isRootUser(supabase))) {
				return fail(403, {
					deleteError: 'Only the Root account can delete a System Admin.'
				});
			}
			// RC-3/I5: Root deleting a System Admin needs a fresh step-up.
			if (!hasFreshGovernanceStepUp(session.user.id, cookies)) {
				return fail(403, { deleteError: GOVERNANCE_STEP_UP_DENIAL });
			}
		}

		if (target.is_active) {
			return fail(400, {
				deleteError: 'Archive this account before deleting it.'
			});
		}

		const admin = createServiceClient();
		const { error: deleteError } = await admin.auth.admin.deleteUser(userId.data);

		if (deleteError) {
			console.error('Delete user error:', deleteError);
			return fail(500, {
				deleteError: deleteError.message ?? 'Failed to delete the account.'
			});
		}

		// Audit the deletion after success so a failed delete is never logged
		// as having happened. The user's profile is already gone, so the
		// audit entry references the snapshot name we saved pre-delete.
		const actor = await resolveActorName(supabase, session.user.email);
		const deletedName = getUserDisplayName(target);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actor.name} permanently deleted the account of ${deletedName} (${target.email ?? userId.data})`,
			severityLevel: 'danger',
			ipAddress: clientIp(getClientAddress),
			eventType: isSystemAdmin ? 'Root Deleted Account' : 'Deleted Account',
			changes: {
				Account: { old: deletedName, new: 'N/A' }
			}
		});

		return { success: true, deletedName };
	}
} satisfies Actions;
