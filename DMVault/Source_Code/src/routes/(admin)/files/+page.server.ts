import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import {
	fetchClientFolders,
	fetchStorageMetrics,
	fetchLatestIntegrityScan,
	parseFilesQuery,
	PAGE_SIZE
} from '$lib/server/queries/files';
import { getClientDisplayName } from '$lib/features/clients/types';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import { triggerIntegrityScan } from '$lib/server/services/integrity-scan';
import { formatName } from '$lib/utils/formatter';

export const load = (async ({ url, depends, locals: { supabase } }) => {
	depends('db:client-profiles');
	const params = parseFilesQuery(url.searchParams);

	try {
		const [page, metrics, latestScan] = await Promise.all([
			fetchClientFolders(supabase, params),
			fetchStorageMetrics(supabase),
			fetchLatestIntegrityScan(supabase)
		]);

		return {
			clients: page.clients,
			pagination: {
				page: params.page,
				pageCount: page.pageCount,
				totalCount: page.totalCount,
				pageSize: PAGE_SIZE
			},
			filters: params,
			storageSizeBytes: metrics.storageSizeBytes,
			totalFilesCount: metrics.totalFilesCount,
			latestScan,
			error: null
		};
	} catch (err) {
		console.error('Files page loader error:', err);
		return {
			clients: [],
			pagination: { page: 1, pageCount: 1, totalCount: 0, pageSize: PAGE_SIZE },
			filters: params,
			storageSizeBytes: 0,
			totalFilesCount: 0,
			latestScan: null,
			error: 'We encountered an error loading the files directory. Please try again later.'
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
		const parsedId = z.string().uuid().safeParse(formData.get('client_id'));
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
	},

	/**
	 * Dispatches integrity-scan.yml for an on-demand storage scan. Rate-limited
	 * to one in-flight (or recently started) run per 15 minutes, mirroring the
	 * manual backup trigger.
	 */
	runScanNow: async ({ locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { scanError: 'Unauthorized.' });

		const verdict = await verifyPermission(supabase, 'files.view');
		if (verdict === 'unavailable') {
			return fail(503, { scanError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { scanError: 'You do not have permission to run integrity scans.' });
		}

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		const result = await triggerIntegrityScan(supabase, {
			actorId: session.user.id,
			actorEmail: session.user.email,
			ipAddress
		});

		if (result.status === 'already_running') {
			return fail(429, {
				scanError: 'An integrity scan is already in progress. Check Scan History shortly.'
			});
		}
		if (result.status === 'dispatch_failed') {
			return fail(500, {
				scanError:
					result.error instanceof Error
						? result.error.message
						: 'Failed to trigger the integrity scan.'
			});
		}

		return { success: true, scanTriggered: true };
	}
} satisfies Actions;
