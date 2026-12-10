import { json } from '@sveltejs/kit';
import { hasPermission } from '$lib/constants/permissions';
import { REPORT_CLIENT_PICKER_MIN_TERM } from '$lib/features/reports/types';
import { searchReportClients } from '$lib/server/queries/reports';
import { sanitizeSearchTerm } from '$lib/server/queries/clients';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermissions
} from '$lib/server/services/permissions';
import type { RequestHandler } from './$types';

const NO_STORE = { 'cache-control': 'no-store' };

/**
 * Debounced typeahead for the /reports Client Report picker.
 * Gated by reports.view + clients.view (the same pair the client report RPC
 * enforces), returns at most REPORT_CLIENT_PICKER_LIMIT slim rows.
 */
export const GET: RequestHandler = async ({ url, locals: { supabase, safeGetSession } }) => {
	const { session } = await safeGetSession();
	if (!session) {
		return json({ clients: [] }, { status: 401, headers: NO_STORE });
	}

	const check = await verifyPermissions(supabase);
	if (check.status === 'unavailable') {
		return json(
			{ clients: [], error: PERMISSIONS_UNAVAILABLE_MESSAGE },
			{ status: 503, headers: NO_STORE }
		);
	}

	if (
		!hasPermission(check.permissions, 'reports.view') ||
		!hasPermission(check.permissions, 'clients.view')
	) {
		return json({ clients: [] }, { status: 403, headers: NO_STORE });
	}

	const term = sanitizeSearchTerm((url.searchParams.get('q') ?? '').slice(0, 100));
	if (term.length < REPORT_CLIENT_PICKER_MIN_TERM) {
		return json({ clients: [] }, { headers: NO_STORE });
	}

	const result = await searchReportClients(supabase, term);
	if (result.error) {
		return json({ clients: [], error: result.error }, { status: 500, headers: NO_STORE });
	}

	return json({ clients: result.clients }, { headers: NO_STORE });
};
