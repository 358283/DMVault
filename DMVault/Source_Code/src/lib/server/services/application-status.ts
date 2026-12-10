import { fail } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { APPLICATION_STATUS, type ApplicationStatus } from '$lib/features/applications/types';
import {
	evaluateDocumentRequirements,
	getStatusDocumentRequirements,
	isForwardStatusTransition
} from '$lib/features/applications/status-requirements';
import { UpdateTimelineStatusSchema } from '$lib/features/timeline/types';
import { fetchApplicationFileSummaries } from '$lib/server/queries/files';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { formatName } from '$lib/utils/formatter';

const TargetApplicationSchema = z.object({
	application_id: z.uuid(),
	title_of_invention: z.string(),
	status: z.enum(APPLICATION_STATUS),
	type_of_invention: z
		.union([
			z.object({ id: z.number().int(), name: z.string() }),
			z.array(z.object({ id: z.number().int(), name: z.string() }))
		])
		.nullable()
		.optional()
});

function extractInventionTypeName(
	relation: z.infer<typeof TargetApplicationSchema>['type_of_invention']
): string | null {
	if (!relation) return null;
	if (Array.isArray(relation)) return relation[0]?.name ?? null;
	return relation.name ?? null;
}

async function resolveActorName(supabase: SupabaseClient, fallback: string): Promise<string> {
	const { data: profile } = await supabase.schema('api').rpc('get_my_profile');
	const row = Array.isArray(profile) ? profile[0] : profile;
	return row
		? formatName(row.first_name ?? '', row.middle_name ?? null, row.last_name ?? '')
		: fallback;
}

function resolveIp(getClientAddress: () => string): string {
	const ip = getClientAddress();
	return ip === '::1' ? '127.0.0.1' : ip;
}

export interface UpdateStatusEvent {
	request: Request;
	locals: {
		supabase: SupabaseClient;
		safeGetSession: () => Promise<{
			session: { user: { id: string; email?: string | null } } | null;
		}>;
	};
	getClientAddress: () => string;
}

/**
 * Shared server action handler for updating `api.ip_applications.status`.
 * Enforces `applications.edit` permission, RLS visibility, and IPOPHL
 * supporting document requirements on forward pipeline transitions.
 */
export async function handleUpdateApplicationStatus({
	request,
	locals: { supabase, safeGetSession },
	getClientAddress
}: UpdateStatusEvent) {
	const { session } = await safeGetSession();
	if (!session) return fail(401, { formError: 'Unauthorized.' });

	const verdict = await verifyPermission(supabase, 'applications.edit');
	if (verdict === 'unavailable') {
		return fail(503, { formError: PERMISSIONS_UNAVAILABLE_MESSAGE });
	}
	if (verdict === 'denied') {
		return fail(403, { formError: 'You do not have permission to edit applications.' });
	}

	const formData = await request.formData();
	const parsed = UpdateTimelineStatusSchema.safeParse({
		application_id: formData.get('application_id'),
		status: formData.get('status')
	});
	if (!parsed.success) return fail(400, { formError: 'Invalid status update payload.' });

	const rawUploadedCount = Number.parseInt(String(formData.get('uploaded_count') ?? '0'), 10);
	const uploadedCount =
		Number.isFinite(rawUploadedCount) && rawUploadedCount > 0 ? rawUploadedCount : 0;

	const { data: rawTarget, error: fetchError } = await supabase
		.schema('api')
		.from('ip_applications')
		.select('application_id, title_of_invention, status, type_of_invention!left (id, name)')
		.eq('application_id', parsed.data.application_id)
		.maybeSingle();

	if (fetchError) {
		console.error('Status update target fetch failed:', fetchError);
		return fail(500, { formError: 'Failed to load application details.' });
	}

	const parsedTarget = TargetApplicationSchema.safeParse(rawTarget);
	if (!parsedTarget.success) {
		return fail(404, { formError: 'Application not found or not accessible.' });
	}

	const target = parsedTarget.data;
	const nextStatus: ApplicationStatus = parsed.data.status;

	if (target.status === nextStatus) {
		return { success: true, message: `Status is already "${nextStatus}".` };
	}

	const inventionTypeName = extractInventionTypeName(target.type_of_invention);
	if (isForwardStatusTransition(target.status, nextStatus)) {
		const { required } = getStatusDocumentRequirements(nextStatus, inventionTypeName);
		if (required.length > 0) {
			const existingFiles = await fetchApplicationFileSummaries(supabase, [target.application_id]);
			const check = evaluateDocumentRequirements({
				currentStatus: target.status,
				targetStatus: nextStatus,
				inventionTypeName,
				existingFiles
			});
			if (!check.satisfied) {
				const missingLabels = check.missing.map((m) => m.label);
				return fail(422, {
					formError: `Missing required supporting document(s): ${missingLabels.join(', ')}.`,
					missingDocuments: missingLabels
				});
			}
		}
	}

	const { error: updateError } = await supabase
		.schema('api')
		.from('ip_applications')
		.update({ status: nextStatus })
		.eq('application_id', target.application_id);

	if (updateError) {
		console.error('Application status update failed:', updateError);
		return fail(500, { formError: 'Failed to update the status.' });
	}

	const actorName = await resolveActorName(supabase, session.user.email ?? 'Unknown');
	const attachmentNote =
		uploadedCount > 0
			? ` with ${uploadedCount} supporting document${uploadedCount === 1 ? '' : 's'} attached`
			: '';

	await insertAuditLog(supabase, {
		actorId: session.user.id,
		details: `${actorName} updated status of "${target.title_of_invention}" from ${target.status} to ${nextStatus}${attachmentNote}`,
		severityLevel: 'notice',
		ipAddress: resolveIp(getClientAddress),
		eventType: 'Updated Status',
		changes: { status: { old: target.status, new: nextStatus } }
	});

	return { success: true, message: `Status updated to "${nextStatus}".` };
}
