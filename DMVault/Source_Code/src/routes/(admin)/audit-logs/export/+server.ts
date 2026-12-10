import { error, type RequestHandler } from '@sveltejs/kit';
import { hasPermission } from '$lib/constants/permissions';
import {
	fetchAuditLogActors,
	fetchAuditLogsForExport,
	parseAuditLogQuery
} from '$lib/server/queries/audit';
import { resolveIpLocationsBounded } from '$lib/server/services/geoip';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermissions
} from '$lib/server/services/permissions';
import { formatName } from '$lib/utils/formatter';
import {
	auditTrailFilename,
	buildAuditTrailCsv,
	describeAuditFilters
} from '$lib/features/audit-logs/export';

/**
 * Audit-trail export (CSV).
 *
 * Re-runs the exact filter/sort the `/audit-logs` view is showing — but across
 * every page, up to the export cap — and returns a downloadable file. The
 * export is itself audited: pulling a compliance extract is a governed action.
 */
export const GET: RequestHandler = async ({
	url,
	locals: { supabase, safeGetSession },
	getClientAddress
}) => {
	const { session } = await safeGetSession();
	if (!session) error(401, 'Unauthorized.');

	// Enforce the same permission the page load does. RLS alone is not enough:
	// without a check, a viewer lacking audit_logs.view would silently receive
	// only their own rows via the `audit_logs_select_own` policy.
	// "Could not verify" is not "denied": a transport failure must not be
	// reported as 403 (see the page load for the same reasoning).
	const check = await verifyPermissions(supabase);
	if (check.status === 'unavailable') error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);

	if (!hasPermission(check.permissions, 'audit_logs.view')) {
		error(403, 'Unauthorized access to audit logs');
	}

	const opts = parseAuditLogQuery(url.searchParams);
	const result = await fetchAuditLogsForExport(supabase, opts);
	if (result.error) error(500, 'Failed to build the audit trail export.');

	// GeoIP is best-effort and bounded (unique IPs only, capped) so a large
	// export never fans out an unbounded burst of lookups.
	const locations = await resolveIpLocationsBounded(result.logs.map((log) => log.ip_address));
	const logs = result.logs.map((log) => ({
		...log,
		ip_location: log.ip_address ? (locations.get(log.ip_address) ?? null) : null
	}));

	const now = new Date();
	const filterSummary = describeAuditFilters(opts);
	// Resolve actor names from the trail vocabulary (covers archived actors that
	// the profile embed drops) rather than the is_active-filtered embed alone.
	const actorNames = Object.fromEntries(
		(await fetchAuditLogActors(supabase))
			.filter((option) => option.actor_id)
			.map((option) => [option.actor_id as string, option.full_name || 'Unknown user'])
	);
	const csv = `\ufeff${buildAuditTrailCsv(logs, {
		generatedAt: now.toLocaleString('en-US'),
		filterSummary,
		rowCount: logs.length,
		totalCount: result.totalCount,
		truncated: result.truncated,
		actorNames
	})}`;

	// Self-audit the export (parity with the reports module's "Generated Report").
	const { data: profile } = await supabase.schema('api').rpc('get_my_profile');
	const actor = Array.isArray(profile) ? profile[0] : profile;
	const actorName = actor
		? formatName(actor.first_name ?? '', actor.middle_name, actor.last_name ?? '')
		: (session.user.email ?? 'Unknown');

	let ipAddress = getClientAddress();
	if (ipAddress === '::1') ipAddress = '127.0.0.1';

	await insertAuditLog(supabase, {
		actorId: session.user.id,
		details:
			`${actorName} exported the audit trail as CSV ` +
			`(${logs.length} of ${result.totalCount} rows)` +
			(filterSummary ? ` — filters: ${filterSummary}` : ''),
		severityLevel: 'notice',
		ipAddress,
		eventType: 'Exported Audit Trail'
	});

	return new Response(csv, {
		headers: {
			'content-type': 'text/csv;charset=utf-8',
			'content-disposition': `attachment; filename="${auditTrailFilename(now)}"`,
			'cache-control': 'no-store',
			'x-audit-truncated': result.truncated ? 'true' : 'false'
		}
	});
};
