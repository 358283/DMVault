import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { hasPermission } from '$lib/constants/permissions';
import {
	comparisonLabel,
	formatPeriodLabel,
	listRecentMonthKeys,
	type ReportPreset
} from '$lib/features/reports/presets';
import {
	REPORT_TYPE_META,
	REPORT_TYPES,
	type AuditReport,
	type ClientReport,
	type ClientStatsReport,
	type FilingsReport,
	type ReportType
} from '$lib/features/reports/types';
import {
	fetchAuditReport,
	fetchClientReport,
	fetchClientStatsReport,
	fetchFilingsReport,
	parseReportQuery
} from '$lib/server/queries/reports';
import { getClientDisplayName } from '$lib/features/clients/types';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission,
	verifyPermissions
} from '$lib/server/services/permissions';
import { formatName } from '$lib/utils/formatter';

interface ReportsPageData {
	filters: {
		report: ReportType;
		preset: ReportPreset;
		month: string | null;
		from: string | null;
		to: string | null;
		client: string | null;
	};
	range: { from: string; to: string };
	periodLabel: string;
	comparisonCaption: string;
	monthOptions: { value: string; label: string }[];
	generatedAt: string;
	/** True when the integrity report is selected but the viewer lacks audit_logs.view. */
	auditLocked: boolean;
	/** True when the client report is selected but the viewer lacks clients.view. */
	clientLocked: boolean;
	canGenerate: boolean;
	filings: FilingsReport | null;
	clientStats: ClientStatsReport | null;
	audit: AuditReport | null;
	clientReport: ClientReport | null;
	/** True when the client report is selected but no client id was provided. */
	clientMissing: boolean;
	error: string | null;
}

export const load = (async ({ url, depends, locals: { supabase, safeGetSession } }) => {
	depends('db:reports');

	const { session } = await safeGetSession();
	if (!session) error(401, 'Unauthorized.');

	const check = await verifyPermissions(supabase);
	if (check.status === 'unavailable') error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);

	const perms = check.permissions;
	if (!hasPermission(perms, 'reports.view')) {
		error(403, 'You do not have permission to view reports.');
	}

	const today = new Date();
	const query = parseReportQuery(url.searchParams, today);
	const auditLocked = query.report === 'integrity' && !hasPermission(perms, 'audit_logs.view');
	const clientLocked = query.report === 'client' && !hasPermission(perms, 'clients.view');

	const base: ReportsPageData = {
		filters: {
			report: query.report,
			preset: query.preset,
			month: query.month,
			from: query.from,
			to: query.to,
			client: query.client
		},
		range: query.range,
		periodLabel: formatPeriodLabel(query.range, query.preset),
		comparisonCaption: comparisonLabel(query.range),
		monthOptions: listRecentMonthKeys(today),
		generatedAt: today.toLocaleDateString('en-US', {
			month: 'long',
			day: 'numeric',
			year: 'numeric'
		}),
		auditLocked,
		clientLocked,
		canGenerate: hasPermission(perms, 'reports.generate'),
		filings: null,
		clientStats: null,
		audit: null,
		clientReport: null,
		clientMissing: query.report === 'client' && !query.client,
		error: null
	};

	try {
		if (query.report === 'filings') {
			base.filings = await fetchFilingsReport(supabase, query.range);
		} else if (query.report === 'clients') {
			base.clientStats = await fetchClientStatsReport(supabase);
		} else if (query.report === 'client') {
			if (!clientLocked && query.client) {
				base.clientReport = await fetchClientReport(supabase, query.client, query.range);
			}
		} else if (!auditLocked) {
			base.audit = await fetchAuditReport(supabase, query.range);
		}
		return base;
	} catch (err) {
		console.error('Failed to load report:', err);
		base.error =
			'We encountered an error while generating the report. The server might be temporarily unavailable. Please try again.';
		return base;
	}
}) satisfies PageServerLoad;

export const actions = {
	/** Audit trail entry for PDF/CSV exports (fire-and-forget from the client). */
	logExport: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized.' });

		const verdict = await verifyPermission(supabase, 'reports.generate');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to generate reports.' });
		}

		const formData = await request.formData();
		const rawReport = String(formData.get('report') ?? '');
		const reportType = (REPORT_TYPES as readonly string[]).includes(rawReport)
			? (rawReport as ReportType)
			: null;
		const period = String(formData.get('period') ?? '').slice(0, 100);
		const rawFormat = String(formData.get('format') ?? 'pdf');
		const format = rawFormat === 'csv' ? 'csv' : 'pdf';
		if (!reportType || !period) return fail(400, { message: 'Invalid export payload.' });

		const { data: profile } = await supabase.schema('api').rpc('get_my_profile');
		const actor = Array.isArray(profile) ? profile[0] : profile;
		const actorName = actor
			? formatName(actor.first_name ?? '', actor.middle_name, actor.last_name ?? '')
			: (session.user.email ?? 'Unknown');

		// Resolve the client name server-side (never trust a client-supplied label).
		let clientName: string | null = null;
		if (reportType === 'client') {
			const rawClient = String(formData.get('client') ?? '');
			const parsedClientId = z.uuid().safeParse(rawClient);
			if (parsedClientId.success) {
				const { data: clientRow } = await supabase
					.schema('api')
					.from('client_profiles')
					.select('client_id, is_individual, first_name, middle_name, last_name, company_name')
					.eq('client_id', parsedClientId.data)
					.single();
				if (clientRow) clientName = getClientDisplayName(clientRow);
			}
		}

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		const formatLabel = format === 'csv' ? 'CSV' : 'PDF';
		const details =
			reportType === 'client' && clientName
				? `${actorName} exported the ${REPORT_TYPE_META[reportType].title} for ${clientName} (${period}) as ${formatLabel}`
				: `${actorName} exported the ${REPORT_TYPE_META[reportType].title} (${period}) as ${formatLabel}`;

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Generated Report'
		});

		return { ok: true };
	}
} satisfies Actions;
