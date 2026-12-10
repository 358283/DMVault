import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { fetchClients, parseClientQuery, PAGE_SIZE } from '$lib/server/queries/clients';
import { getClientDisplayName } from '$lib/features/clients/types';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import { formatName } from '$lib/utils/formatter';

export const load = (async ({ url, depends, locals: { supabase } }) => {
	depends('db:client-profiles');

	const params = parseClientQuery(url.searchParams);

	try {
		const page = await fetchClients(supabase, params);

		return {
			clients: page.clients,
			pagination: {
				page: params.page,
				pageCount: page.pageCount,
				totalCount: page.totalCount,
				pageSize: PAGE_SIZE
			},
			filters: params,
			error: null
		};
	} catch (err) {
		console.error('Client profiles load error:', err);
		return {
			clients: [],
			pagination: { page: 1, pageCount: 1, totalCount: 0, pageSize: PAGE_SIZE },
			filters: params,
			error:
				'We encountered an error while fetching client profiles. Please refresh the page or try again later.'
		};
	}
}) satisfies PageServerLoad;

export const actions = {
	archiveClient: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { archiveError: 'Unauthorized.' });

		const verdict = await verifyPermission(supabase, 'clients.archive');
		if (verdict === 'unavailable') {
			return fail(503, { archiveError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { archiveError: 'You do not have permission to archive client profiles.' });
		}

		const formData = await request.formData();
		const parsedId = z.uuid().safeParse(formData.get('client_id'));
		if (!parsedId.success) {
			return fail(400, { archiveError: 'A valid client ID is required.' });
		}
		const clientId = parsedId.data;

		const now = new Date().toISOString();
		const { data: archived, error: archiveError } = await supabase
			.schema('api')
			.from('client_profiles')
			.update({ is_archived: true, archived_at: now })
			.eq('client_id', clientId)
			.select('client_id, is_individual, first_name, last_name, middle_name, company_name');

		if (archiveError) {
			console.error('Archive client error:', archiveError);
			return fail(500, { archiveError: 'Failed to archive client.' });
		}
		if (!archived || archived.length === 0) {
			return fail(404, { archiveError: 'Client profile not found or not accessible.' });
		}

		const clientRow = archived[0];
		const clientName = getClientDisplayName(clientRow);

		const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
		const actorName = profile
			? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
			: (session.user.email ?? 'Unknown');

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} archived client ${clientId} (${clientName})`,
			severityLevel: 'warning',
			ipAddress,
			eventType: 'Archived Client'
		});

		return { success: true, archivedId: clientId };
	}
} satisfies Actions;
