import type { Actions, PageServerLoad } from './$types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import {
	ClientVaultProfileSchema,
	FILE_AUDIT_EVENTS,
	UpdateFileMetadataSchema
} from '$lib/features/files/types';
import {
	fetchClientVaultApplications,
	fetchFilesForApplications,
	fetchMyFileDeks
} from '$lib/server/queries/files';
import { hasPermission } from '$lib/constants/permissions';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission,
	verifyPermissions
} from '$lib/server/services/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import { formatName } from '$lib/utils/formatter';

const CLIENT_COLUMNS =
	'client_id, is_individual, first_name, last_name, middle_name, email, mobile_number, nationality, company_name, company_address, created_at, updated_at';

export const load = (async ({ params, depends, locals: { supabase, safeGetSession } }) => {
	depends('db:client-vault');

	const { session } = await safeGetSession();
	if (!session) throw error(401, 'Unauthorized');

	const parsedId = z.uuid().safeParse(params.id);
	if (!parsedId.success) throw error(404, 'Client folder not found.');
	const clientId = parsedId.data;

	const { data: clientRow, error: clientError } = await supabase
		.schema('api')
		.from('client_profiles')
		.select(CLIENT_COLUMNS)
		.eq('client_id', clientId)
		.single();

	if (clientError || !clientRow) throw error(404, 'Client folder not found.');

	const clientParsed = ClientVaultProfileSchema.safeParse(clientRow);
	if (!clientParsed.success) {
		console.error('Client vault profile validation failure:', clientParsed.error);
		throw error(500, 'Invalid client record received.');
	}

	// Supplementary data degrades to empty lists instead of failing the page -
	// the vault still renders the client hero when applications/files error.
	const applications = await fetchClientVaultApplications(supabase, clientId).catch(
		(err: unknown) => {
			console.error('Failed to load vault applications:', err);
			return [];
		}
	);

	const files = await fetchFilesForApplications(
		supabase,
		applications.map((app) => app.application_id)
	);
	const myFileDeks = await fetchMyFileDeks(
		supabase,
		files.map((file) => file.file_id),
		session.user.id
	);

	return {
		client: clientParsed.data,
		applications,
		files,
		myFileDeks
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

		const actorName = await resolveActorName(supabase, session.user.email);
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

		const actorName = await resolveActorName(supabase, session.user.email);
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
