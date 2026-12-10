import { z } from 'zod';
import { formatCurrency } from '$lib/utils/formatter';

// ── Report types ────────────────────────────────────────────────

export const REPORT_TYPES = ['filings', 'clients', 'integrity', 'client'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

/** Minimum term length the client picker searches for. */
export const REPORT_CLIENT_PICKER_MIN_TERM = 2;
/** Maximum client rows returned by the picker search endpoint. */
export const REPORT_CLIENT_PICKER_LIMIT = 20;

export type ReportExportFormat = 'pdf' | 'csv';

export const REPORT_TYPE_META: Record<
	ReportType,
	{ title: string; description: string; pdfBaseName: string }
> = {
	filings: {
		title: 'Monthly Filing Report',
		description: 'Applications & revenue overview by IP type',
		pdfBaseName: 'monthly_filing_report'
	},
	clients: {
		title: 'Client Statistics',
		description: 'Client demographics & filing rankings',
		pdfBaseName: 'client_statistics_report'
	},
	integrity: {
		title: 'Data Integrity & Security',
		description: 'System security & data integrity metrics',
		pdfBaseName: 'data_integrity_security_report'
	},
	client: {
		title: 'Client Report',
		description: 'Single-client portfolio, filings, billing & deadlines',
		pdfBaseName: 'client_report'
	}
};

/** Slim client row used by the /reports client picker (server search). */
export const ReportClientOptionSchema = z.object({
	client_id: z.uuid(),
	is_individual: z.boolean(),
	first_name: z.string(),
	middle_name: z.string().nullable(),
	last_name: z.string(),
	company_name: z.string().nullable(),
	tin: z.string().nullable(),
	email: z.string().nullable()
});
export type ReportClientOption = z.infer<typeof ReportClientOptionSchema>;

export const ReportClientSearchResponseSchema = z.object({
	clients: z.array(ReportClientOptionSchema)
});

/** Shared categorical palette (matches the dashboard invention-type hues). */
export const REPORT_CHART_COLORS = [
	'hsl(217, 91%, 60%)',
	'hsl(142, 71%, 45%)',
	'hsl(47, 96%, 53%)',
	'hsl(262, 83%, 58%)',
	'hsl(12, 76%, 61%)',
	'hsl(195, 74%, 50%)',
	'hsl(330, 70%, 55%)',
	'hsl(170, 65%, 45%)'
] as const;

export const SEVERITY_COLORS: Record<string, string> = {
	danger: 'hsl(0, 72%, 51%)',
	warning: 'hsl(38, 92%, 50%)',
	notice: 'hsl(142, 71%, 45%)',
	neutral: 'hsl(217, 91%, 60%)'
};

export const SEVERITY_LABELS: Record<string, string> = {
	danger: 'Danger',
	warning: 'Warning',
	notice: 'Notice',
	neutral: 'Neutral'
};

// ── Shared payload pieces ───────────────────────────────────────

export const ReportCompanySchema = z.object({
	company_name: z.string(),
	contact_info: z.string(),
	registered_address: z.string()
});
export type ReportCompany = z.infer<typeof ReportCompanySchema>;

export const ReportRangeSchema = z.object({ from: z.string(), to: z.string() });
export type ReportRange = z.infer<typeof ReportRangeSchema>;

// ── Monthly Filing Report payload (api.get_report_filings) ─────

export const FilingsReportSchema = z.object({
	company: ReportCompanySchema,
	range: ReportRangeSchema,
	previous_range: ReportRangeSchema,
	current: z.object({
		total_filings: z.number().int(),
		total_revenue: z.number(),
		by_type: z.array(z.object({ name: z.string(), filings: z.number().int() }))
	}),
	previous: z.object({
		total_filings: z.number().int(),
		total_revenue: z.number()
	}),
	trend: z.array(z.object({ month: z.string(), filings: z.number().int() }))
});
export type FilingsReport = z.infer<typeof FilingsReportSchema>;

// ── Client Statistics payload (api.get_report_client_stats) ────

export const ClientStatsReportSchema = z.object({
	company: ReportCompanySchema,
	total_clients: z.number().int(),
	individual_clients: z.number().int(),
	company_clients: z.number().int(),
	nationalities: z.array(z.object({ nationality: z.string(), clients: z.number().int() })),
	top_clients: z.array(
		z.object({ name: z.string(), client_type: z.string(), filings: z.number().int() })
	),
	total_filings: z.number().int(),
	individual_filings: z.number().int(),
	company_filings: z.number().int()
});
export type ClientStatsReport = z.infer<typeof ClientStatsReportSchema>;

// ── Data Integrity payload (api.get_report_audit) ──────────────

export const AuditReportSchema = z.object({
	company: ReportCompanySchema,
	range: ReportRangeSchema,
	total_events: z.number().int(),
	danger_events: z.number().int(),
	warning_events: z.number().int(),
	notice_events: z.number().int(),
	neutral_events: z.number().int(),
	unique_users: z.number().int(),
	by_event_type: z.array(z.object({ event: z.string(), count: z.number().int() })),
	top_users: z.array(z.object({ name: z.string(), role: z.string(), events: z.number().int() })),
	security_alerts: z.array(
		z.object({
			timestamp: z.string(),
			severity: z.string(),
			event_type: z.string(),
			details: z.string(),
			ip_address: z.string().nullable()
		})
	),
	trend: z.array(z.object({ month: z.string(), events: z.number().int() }))
});
export type AuditReport = z.infer<typeof AuditReportSchema>;

// ── Individual Client Report payload (api.get_report_client) ────

export const ClientReportSchema = z.object({
	company: ReportCompanySchema,
	client: z.object({
		client_id: z.uuid(),
		is_individual: z.boolean(),
		first_name: z.string(),
		middle_name: z.string().nullable(),
		last_name: z.string(),
		email: z.string().nullable(),
		mobile_number: z.string().nullable(),
		nationality: z.string().nullable(),
		company_name: z.string().nullable(),
		tin: z.string().nullable(),
		business_style: z.string().nullable(),
		registered_address: z.string().nullable(),
		created_at: z.string()
	}),
	range: ReportRangeSchema,
	current: z.object({
		total_filings: z.number().int(),
		total_fees: z.number(),
		by_type: z.array(z.object({ name: z.string(), filings: z.number().int() })),
		by_status: z.array(z.object({ status: z.string(), count: z.number().int() }))
	}),
	billing: z.object({
		total_invoiced: z.number(),
		total_paid: z.number(),
		outstanding_balance: z.number(),
		invoice_count: z.number().int()
	}),
	deadlines: z.array(
		z.object({
			application_id: z.uuid(),
			application_number: z.string().nullable(),
			title_of_invention: z.string(),
			type_of_invention: z.string(),
			status: z.string(),
			deadline: z.string()
		})
	),
	trend: z.array(z.object({ month: z.string(), filings: z.number().int() }))
});
export type ClientReport = z.infer<typeof ClientReportSchema>;

// ── Highlight model (preview + PDF shared) ─────────────────────

export interface ReportHighlight {
	text: string;
	type: 'positive' | 'neutral' | 'negative';
}

// ── Number formatting helpers ──────────────────────────────────

/** "+12%" / "-5%" change string with a direction for styling. */
export function pctChange(
	current: number,
	prev: number
): { value: string; direction: 'up' | 'down' } {
	if (prev === 0) return { value: current > 0 ? '+100%' : '0%', direction: 'up' };
	const pct = ((current - prev) / prev) * 100;
	return {
		value: `${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%`,
		direction: pct >= 0 ? 'up' : 'down'
	};
}

/** Compact on-screen peso: ₱125K / ₱1.2M. Falls back to full currency under 1K. */
export function formatCompactPeso(value: number): string {
	if (value >= 1_000_000) return `₱${(value / 1_000_000).toFixed(1)}M`;
	if (value >= 1_000) return `₱${(value / 1_000).toFixed(0)}K`;
	return formatCurrency(value);
}

/** jsPDF's helvetica lacks the ₱ glyph - PDF money renders as "PHP 1,200.00". */
export function formatPdfCurrency(value: number): string {
	const formatted = formatCurrency(value)
		.replace(/₱/g, 'PHP')
		.replace(/\u00a0/g, ' ')
		.replace(/\u202f/g, ' ')
		.trim();
	if (formatted.startsWith('PHP') && !formatted.startsWith('PHP ')) {
		return 'PHP ' + formatted.slice(3);
	}
	return formatted;
}

/** Compact PDF peso: "PHP 125K" / "PHP 1.2M". */
export function formatPdfCompact(value: number): string {
	if (value >= 1_000_000) return `PHP ${(value / 1_000_000).toFixed(1)}M`;
	if (value >= 1_000) return `PHP ${(value / 1_000).toFixed(0)}K`;
	return formatPdfCurrency(value);
}
