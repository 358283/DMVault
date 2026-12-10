import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import {
	fetchApplications,
	fetchInventionTypes,
	parseApplicationQuery,
	PAGE_SIZE
} from '$lib/server/queries/applications';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import { formatName } from '$lib/utils/formatter';

export const load = (async ({ url, depends, locals: { supabase } }) => {
	depends('db:ip-applications');

	const params = parseApplicationQuery(url.searchParams);

	try {
		const [page, inventionTypes] = await Promise.all([
			fetchApplications(supabase, params),
			fetchInventionTypes(supabase)
		]);

		return {
			applications: page.applications,
			pagination: {
				page: params.page,
				pageCount: page.pageCount,
				totalCount: page.totalCount,
				pageSize: PAGE_SIZE
			},
			filters: params,
			inventionTypes,
			error: null
		};
	} catch {
		return {
			applications: [],
			pagination: { page: 1, pageCount: 1, totalCount: 0, pageSize: PAGE_SIZE },
			filters: params,
			inventionTypes: [],
			error:
				'We encountered an error while fetching data. The server might be temporarily unavailable. Please refresh the page.'
		};
	}
}) satisfies PageServerLoad;

export const actions = {
	archiveApplication: async ({
		request,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { archiveError: 'Unauthorized.' });

		// Effective permissions of the caller (RLS is the enforcement backstop)
		const verdict = await verifyPermission(supabase, 'applications.archive');
		if (verdict === 'unavailable') {
			return fail(503, { archiveError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { archiveError: 'You do not have permission to archive applications.' });
		}

		const formData = await request.formData();
		const parsedId = z.uuid().safeParse(formData.get('application_id'));
		if (!parsedId.success)
			return fail(400, { archiveError: 'A valid application ID is required.' });
		const applicationId = parsedId.data;

		// RLS-enforced write via the authenticating user's session client - no
		// service-role/admin client, so PostgreSQL policies decide what passes.
		const now = new Date().toISOString();
		const { data: archived, error: archiveError } = await supabase
			.schema('api')
			.from('ip_applications')
			.update({ is_archived: true, archived_at: now })
			.eq('application_id', applicationId)
			.select('application_id, title_of_invention');

		if (archiveError) {
			console.error('Archive application error:', archiveError);
			return fail(500, { archiveError: 'Failed to archive application.' });
		}
		if (!archived || archived.length === 0) {
			// RLS silently filters rows the user cannot see/update
			return fail(404, { archiveError: 'Application not found or not accessible.' });
		}

		const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
		const actorName = profile
			? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
			: (session.user.email ?? 'Unknown');

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} archived application ${applicationId} (${archived[0].title_of_invention})`,
			severityLevel: 'warning',
			ipAddress,
			eventType: 'Archived Application'
		});

		return { success: true, archivedId: applicationId };
	}
} satisfies Actions;
