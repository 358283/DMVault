import type { Actions, PageServerLoad } from './$types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import {
	fetchApplicationById,
	fetchInventionTypes,
	fetchOfficeActions,
	fetchProtectionStatuses,
	fetchTeamRoles
} from '$lib/server/queries/applications';
import { fetchApplicationFiles, fetchMyFileDeks } from '$lib/server/queries/files';
import { fetchTimelineTasks } from '$lib/server/queries/timeline';
import { UpdateApplicationSchema } from '$lib/features/applications/types';
import { FILE_AUDIT_EVENTS, UpdateFileMetadataSchema } from '$lib/features/files/types';

import {
	buildEditData,
	computeApplicationChanges,
	payloadToEditData
} from '$lib/features/applications/utils';
import { hasPermission } from '$lib/constants/permissions';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission,
	verifyPermissions
} from '$lib/server/services/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import { handleUpdateApplicationStatus } from '$lib/server/services/application-status';
import { fetchUserIdsByRoles, insertNotificationBatch } from '$lib/server/services/notifications';
import { formatName } from '$lib/utils/formatter';
import { firstMarkupField } from '$lib/utils/input-injection';

export const load = (async ({ params, depends, locals: { supabase, safeGetSession } }) => {
	depends('db:application-detail');

	// UUID-only routing: application-number ids and the old 307 fallback are
	// deprecated - anything that is not a valid UUID is a plain 404.
	const parsedId = z.uuid().safeParse(params.id);
	if (!parsedId.success) error(404, 'Application not found.');
	const applicationId = parsedId.data;

	const [application, inventionTypes, protectionStatuses, officeActions, teamRoles, tasks] =
		await Promise.all([
			fetchApplicationById(supabase, applicationId),
			fetchInventionTypes(supabase),
			fetchProtectionStatuses(supabase),
			fetchOfficeActions(supabase),
			fetchTeamRoles(supabase),
			// Prosecution-timeline tasks (open items with due dates); degrades to []
			// on error inside the query, so the page never fails on tasks alone.
			fetchTimelineTasks(supabase, [applicationId])
		]);

	// Null means the row does not exist OR is hidden by team-scoped RLS - both
	// surface as 404 so other teams' application existence is never leaked.
	if (!application) error(404, 'Application not found.');

	// Files of this application (RLS: uploader / team / admin / DEK holder)
	// plus the caller's own wrapped DEKs - everything the client-side crypto
	// pipeline needs, nothing more.
	const { session } = await safeGetSession();
	const files = await fetchApplicationFiles(supabase, applicationId);
	const myFileDeks = session
		? await fetchMyFileDeks(
				supabase,
				files.map((f) => f.file_id),
				session.user.id
			)
		: [];

	return {
		application,
		inventionTypes,
		protectionStatuses,
		officeActions,
		teamRoles,
		files,
		myFileDeks,
		tasks
	};
}) satisfies PageServerLoad;

/** Resolves the actor's display name for audit entries (email fallback). */
async function resolveActorName(
	supabase: SupabaseClient,
	fallbackEmail: string | undefined
): Promise<string> {
	const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');
	const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
	return profile
		? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
		: (fallbackEmail ?? 'Unknown');
}

export const actions = {
	saveApplication: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { saveError: 'Unauthorized.' });

		// Effective permissions of the caller (RLS is the enforcement backstop)
		const verdict = await verifyPermission(supabase, 'applications.edit');
		if (verdict === 'unavailable') {
			return fail(503, { saveError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { saveError: 'You do not have permission to edit applications.' });
		}

		const formData = await request.formData();
		const parsedId = z.uuid().safeParse(formData.get('application_id'));
		if (!parsedId.success) return fail(400, { saveError: 'A valid application ID is required.' });
		const applicationId = parsedId.data;

		let rawPayload: unknown;
		try {
			rawPayload = JSON.parse(String(formData.get('payload') ?? ''));
		} catch {
			return fail(400, { saveError: 'Invalid update payload.' });
		}

		// Strict whitelist validation - the old project passed raw client JSON
		// straight into the UPDATE (mass-assignment). Unknown keys now 400.
		const parsedPayload = UpdateApplicationSchema.safeParse(rawPayload);
		if (!parsedPayload.success) {
			const issue = parsedPayload.error.issues[0];
			const field = issue?.path.join('.') || 'payload';
			return fail(400, { saveError: `Invalid ${field}: ${issue?.message ?? 'invalid value'}` });
		}
		const payload = parsedPayload.data;

		// Resolve the actor + client IP once up front so the injection guard and
		// the audit trail share the same values (and the guard runs before any
		// database write).
		const actorName = await resolveActorName(supabase, session.user.email);
		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		// Reject HTML/script markup before any database write (defense-in-depth on
		// top of Svelte auto-escaping); mirrors the new-filing / invoices guards.
		const markupFields: Array<[string, string]> = [
			['title_of_invention', payload.title_of_invention],
			['application_number', payload.application_number ?? ''],
			['remarks', payload.remarks ?? ''],
			['ipophil_link', payload.ipophil_link ?? '']
		];
		payload.inventor_names.forEach((value, index) =>
			markupFields.push([`inventor_names[${index}]`, value])
		);
		payload.contact_details.forEach((value, index) =>
			markupFields.push([`contact_details[${index}]`, value])
		);

		const markup = firstMarkupField(markupFields);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actorName} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, { saveError: `"${markup.field}" contains disallowed HTML/script content.` });
		}

		// team_assigned must reference a real team role (DB-driven registry)
		if (payload.team_assigned !== null) {
			const teamRoles = await fetchTeamRoles(supabase);
			if (!teamRoles.includes(payload.team_assigned)) {
				return fail(400, { saveError: 'Invalid team assignment.' });
			}
		}

		// Current row for the server-side audit diff (RLS: invisible → null)
		const current = await fetchApplicationById(supabase, applicationId);
		if (!current) return fail(404, { saveError: 'Application not found or not accessible.' });

		// The audit diff is computed on the server from trusted data - the
		// client never supplies the `changes` JSON (it could forge history).
		const [inventionTypes, protectionStatuses, officeActions] = await Promise.all([
			fetchInventionTypes(supabase),
			fetchProtectionStatuses(supabase),
			fetchOfficeActions(supabase)
		]);
		const changes = computeApplicationChanges(buildEditData(current), payloadToEditData(payload), {
			inventionTypes,
			protectionStatuses,
			officeActions
		});

		if (!changes) {
			// Payload normalized to the stored values - nothing to write
			return { success: true, changed: false };
		}

		// RLS-enforced write via the authenticating user's session client - no
		// service-role/admin client, so PostgreSQL policies decide what passes.
		const { data: updated, error: updateError } = await supabase
			.schema('api')
			.from('ip_applications')
			.update(payload)
			.eq('application_id', applicationId)
			.select('application_id, title_of_invention');

		if (updateError) {
			console.error('Save application error:', updateError);
			return fail(500, { saveError: 'Failed to save changes.' });
		}
		if (!updated || updated.length === 0) {
			// RLS silently filters rows the user cannot see/update
			return fail(404, { saveError: 'Application not found or not accessible.' });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} edited application ${applicationId} (${updated[0].title_of_invention})`,
			changes,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Edited Application'
		});

		// ── Team reassignment notifications (best effort, never blocks) ──────
		// The old team loses visibility under team-scoped RLS the moment the
		// row moves, so both sides must be notified here - there is no other
		// signal for either team.
		const teamChange = changes['team_assigned'];
		if (teamChange) {
			try {
				const previousTeam = (teamChange.old as string | null) ?? null;
				const newTeam = (teamChange.new as string | null) ?? null;
				const link = `/application/${applicationId}`;
				const title = updated[0].title_of_invention;

				// New team + System Admins (same convention as new-filing; admins
				// appear only in this batch, never the previous team's).
				if (newTeam) {
					const recipientIds = await fetchUserIdsByRoles(
						supabase,
						[newTeam, 'System Admin'],
						session.user.id
					);
					await insertNotificationBatch(supabase, recipientIds, {
						actorId: session.user.id,
						title: 'Application Assigned to Your Team',
						message: `${actorName} assigned "${title}" to your team (previously: ${previousTeam ?? 'Unassigned'})`,
						link
					});
				}

				// Previous team - told where the application went.
				if (previousTeam) {
					const recipientIds = await fetchUserIdsByRoles(supabase, [previousTeam], session.user.id);
					await insertNotificationBatch(supabase, recipientIds, {
						actorId: session.user.id,
						title: 'Application Reassigned',
						message: `${actorName} moved "${title}" from your team to ${newTeam ?? 'Unassigned'}`,
						link
					});
				}
			} catch (notificationError) {
				console.error('Failed to send team reassignment notifications:', notificationError);
			}
		}

		return { success: true, changed: true };
	},

	updateStatus: (event) => handleUpdateApplicationStatus(event),

	archiveFile: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { fileError: 'Unauthorized.' });

		const verdict = await verifyPermission(supabase, 'files.archive');
		if (verdict === 'unavailable') {
			return fail(503, { fileError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { fileError: 'You do not have permission to archive files.' });
		}

		const formData = await request.formData();
		const parsedId = z.uuid().safeParse(formData.get('file_id'));
		if (!parsedId.success) return fail(400, { fileError: 'A valid file ID is required.' });
		const fileId = parsedId.data;

		// RLS-enforced write - the update policy re-checks files.archive and
		// uploader/team/admin scope. Zero rows = invisible or forbidden.
		const { data: updated, error: updateError } = await supabase
			.schema('api')
			.from('file_metadata')
			.update({ is_archived: true, archived_at: new Date().toISOString() })
			.eq('file_id', fileId)
			.select('file_id, file_name');

		if (updateError) {
			console.error('Archive file error:', updateError);
			return fail(500, { fileError: 'Failed to archive the file.' });
		}
		if (!updated || updated.length === 0) {
			return fail(404, { fileError: 'File not found or not accessible.' });
		}

		const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');
		const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
		const actorName = profile
			? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
			: (session.user.email ?? 'Unknown');

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} archived file "${updated[0].file_name}" (${fileId})`,
			severityLevel: 'warning',
			ipAddress,
			eventType: FILE_AUDIT_EVENTS.archive
		});

		return { success: true, archived: true };
	},

	archiveFiles: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { fileError: 'Unauthorized.' });

		const verdict = await verifyPermission(supabase, 'files.archive');
		if (verdict === 'unavailable') {
			return fail(503, { fileError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { fileError: 'You do not have permission to archive files.' });
		}

		const formData = await request.formData();
		let rawIds: unknown;
		try {
			rawIds = JSON.parse(String(formData.get('file_ids') ?? ''));
		} catch {
			return fail(400, { fileError: 'Invalid file selection.' });
		}
		const parsedIds = z.array(z.uuid()).min(1).max(100).safeParse(rawIds);
		if (!parsedIds.success) {
			return fail(400, { fileError: 'A valid selection of 1-100 files is required.' });
		}
		const fileIds = [...new Set(parsedIds.data)];

		// One RLS-enforced batch write - rows outside the caller's scope are
		// skipped by the update policy, so the response reports the true count.
		const { data: updated, error: updateError } = await supabase
			.schema('api')
			.from('file_metadata')
			.update({ is_archived: true, archived_at: new Date().toISOString() })
			.in('file_id', fileIds)
			.select('file_id, file_name');

		if (updateError) {
			console.error('Batch archive files error:', updateError);
			return fail(500, { fileError: 'Failed to archive the selected files.' });
		}
		if (!updated || updated.length === 0) {
			return fail(404, { fileError: 'None of the selected files were found or accessible.' });
		}

		const actorName = await resolveActorName(supabase, session.user.email);
		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		const names = updated.map((row) => `"${row.file_name}"`).join(', ');
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} batch archived ${updated.length} file(s): ${names}`,
			severityLevel: 'warning',
			ipAddress,
			eventType: FILE_AUDIT_EVENTS.archive
		});

		return { success: true, archivedCount: updated.length };
	},

	updateFileMetadata: async ({
		request,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { fileError: 'Unauthorized.' });

		// Rename is a metadata write: allowed for uploaders and revisors;
		// ownership/team scope is re-enforced by the RLS update policy.
		const check = await verifyPermissions(supabase);
		if (check.status === 'unavailable') {
			return fail(503, { fileError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		const granted = check.permissions;
		if (
			!hasPermission(granted, 'files.upload') &&
			!hasPermission(granted, 'files.revision') &&
			!hasPermission(granted, 'files.archive')
		) {
			return fail(403, { fileError: 'You do not have permission to edit files.' });
		}

		const formData = await request.formData();
		const parsedId = z.uuid().safeParse(formData.get('file_id'));
		if (!parsedId.success) return fail(400, { fileError: 'A valid file ID is required.' });
		const fileId = parsedId.data;

		const parsedPayload = UpdateFileMetadataSchema.safeParse({
			file_name: formData.get('file_name')
		});
		if (!parsedPayload.success) {
			return fail(400, {
				fileError: parsedPayload.error.issues[0]?.message ?? 'Invalid file name.'
			});
		}

		const { data: updated, error: updateError } = await supabase
			.schema('api')
			.from('file_metadata')
			.update({ file_name: parsedPayload.data.file_name })
			.eq('file_id', fileId)
			.select('file_id, file_name');

		if (updateError) {
			console.error('Rename file error:', updateError);
			return fail(500, { fileError: 'Failed to rename the file.' });
		}
		if (!updated || updated.length === 0) {
			return fail(404, { fileError: 'File not found or not accessible.' });
		}

		const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');
		const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
		const actorName = profile
			? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
			: (session.user.email ?? 'Unknown');

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} renamed file ${fileId} to "${updated[0].file_name}"`,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Edited File'
		});

		return { success: true, renamed: true };
	}
} satisfies Actions;
