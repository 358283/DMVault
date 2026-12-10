import {
	pctChange,
	type AuditReport,
	type ClientReport,
	type ClientStatsReport,
	type FilingsReport,
	type ReportHighlight
} from './types';

// ── Shared report computations ──────────────────────────────────
// Pure helpers consumed by BOTH the on-screen previews and the PDF builders,
// so the two never drift apart (the legacy page recomputed these in 3 places).

export interface TypeBreakdownEntry {
	name: string;
	filings: number;
	/** Revenue allocated proportionally to filing share (payments aren't type-linked). */
	revenue: number;
	sharePct: number;
}

/** Filings by IP type with proportionally allocated period revenue. */
export function computeTypeBreakdown(report: FilingsReport): TypeBreakdownEntry[] {
	const { total_filings, total_revenue, by_type } = report.current;
	return by_type.map((t) => ({
		name: t.name,
		filings: t.filings,
		revenue: total_filings > 0 ? (t.filings / total_filings) * total_revenue : 0,
		sharePct: total_filings > 0 ? (t.filings / total_filings) * 100 : 0
	}));
}

/** Average revenue per filing for the current period. */
export function avgRevenuePerFiling(report: FilingsReport): number {
	const { total_filings, total_revenue } = report.current;
	return total_filings > 0 ? total_revenue / total_filings : 0;
}

// ── Auto-generated key highlights ───────────────────────────────

export function filingsHighlights(report: FilingsReport): ReportHighlight[] {
	const items: ReportHighlight[] = [];
	const { total_filings, total_revenue } = report.current;
	const { total_filings: prevFilings, total_revenue: prevRevenue } = report.previous;

	const filingsTrend = pctChange(total_filings, prevFilings);
	if (total_filings > prevFilings) {
		items.push({
			text: `Filings increased by ${filingsTrend.value} compared to previous period`,
			type: 'positive'
		});
	} else if (total_filings < prevFilings) {
		items.push({
			text: `Filings decreased by ${filingsTrend.value} compared to previous period`,
			type: 'negative'
		});
	}

	const revenueTrend = pctChange(total_revenue, prevRevenue);
	if (total_revenue > prevRevenue) {
		items.push({ text: `Overall revenue grew by ${revenueTrend.value}`, type: 'positive' });
	} else if (total_revenue < prevRevenue) {
		items.push({
			text: `Revenue declined by ${revenueTrend.value} vs previous period`,
			type: 'negative'
		});
	}

	const topType = computeTypeBreakdown(report).sort((a, b) => b.filings - a.filings)[0];
	if (topType) {
		items.push({
			text: `${topType.name} applications lead with ${topType.filings} filings this period`,
			type: 'neutral'
		});
	}

	if (items.length === 0) {
		items.push({ text: 'No significant changes detected this period', type: 'neutral' });
	}
	return items;
}

export function clientStatsHighlights(report: ClientStatsReport): ReportHighlight[] {
	const items: ReportHighlight[] = [];
	const {
		total_clients,
		individual_clients,
		company_clients,
		nationalities,
		top_clients,
		total_filings,
		individual_filings,
		company_filings
	} = report;

	if (total_clients > 0) {
		items.push({
			text: `Individual clients make up ${((individual_clients / total_clients) * 100).toFixed(0)}% of the total client base`,
			type: 'neutral'
		});
	}

	const topNat = nationalities[0];
	if (topNat && total_clients > 0) {
		items.push({
			text: `${topNat.nationality} nationals account for ${((topNat.clients / total_clients) * 100).toFixed(0)}% of all clients`,
			type: 'neutral'
		});
	}

	const topClient = top_clients[0];
	if (topClient) {
		items.push({
			text: `${topClient.name} leads with ${topClient.filings} total filings`,
			type: 'positive'
		});
	}

	if (company_clients > 0 && individual_clients > 0 && total_filings > 0) {
		const avgCompany = company_filings / company_clients;
		const avgIndividual = individual_filings / individual_clients;
		if (avgIndividual > 0) {
			items.push({
				text: `Company clients file ${(avgCompany / avgIndividual).toFixed(1)}x more applications on average`,
				type: 'neutral'
			});
		}
	}

	if (items.length === 0) {
		items.push({ text: 'No client data available for analysis', type: 'neutral' });
	}
	return items;
}

export function clientReportHighlights(report: ClientReport): ReportHighlight[] {
	const items: ReportHighlight[] = [];
	const { current, billing, deadlines } = report;

	const topType = current.by_type[0];
	if (topType && current.total_filings > 0) {
		items.push({
			text: `${topType.name} leads with ${topType.filings} filing${topType.filings !== 1 ? 's' : ''} this period`,
			type: 'neutral'
		});
	}

	const topStatus = current.by_status[0];
	if (topStatus && current.total_filings > 0) {
		items.push({
			text: `${topStatus.count} application${topStatus.count !== 1 ? 's' : ''} in "${topStatus.status}" status`,
			type: 'neutral'
		});
	}

	if (billing.outstanding_balance > 0) {
		items.push({
			text: `Outstanding balance of ${billing.outstanding_balance.toLocaleString('en-US', { style: 'currency', currency: 'PHP' })}`,
			type: 'negative'
		});
	} else if (billing.invoice_count > 0) {
		items.push({ text: 'No outstanding balance on record', type: 'positive' });
	}

	if (deadlines.length > 0) {
		items.push({
			text: `${deadlines.length} deadline${deadlines.length !== 1 ? 's' : ''} within the selected period`,
			type: 'neutral'
		});
	}

	if (items.length === 0) {
		items.push({
			text: 'No activity recorded for this client in the selected period',
			type: 'neutral'
		});
	}
	return items;
}

export function auditHighlights(report: AuditReport): ReportHighlight[] {
	const items: ReportHighlight[] = [];
	const { total_events, danger_events, warning_events, unique_users, by_event_type, top_users } =
		report;

	if (danger_events > 0) {
		items.push({
			text: `${danger_events} danger-level event${danger_events !== 1 ? 's' : ''} detected in this period, review recommended`,
			type: 'negative'
		});
	} else {
		items.push({
			text: 'No danger-level security events recorded in this period',
			type: 'positive'
		});
	}

	if (warning_events > 0) {
		items.push({
			text: `${warning_events} warning-level event${warning_events !== 1 ? 's' : ''} logged, monitor for patterns`,
			type: 'neutral'
		});
	}

	if (unique_users > 0) {
		items.push({
			text: `${unique_users} unique user${unique_users !== 1 ? 's' : ''} generated audit trail entries`,
			type: 'neutral'
		});
	}

	const topEvent = by_event_type[0];
	if (topEvent && total_events > 0) {
		items.push({
			text: `"${topEvent.event}" is the most frequent event type at ${((topEvent.count / total_events) * 100).toFixed(0)}% of total`,
			type: 'neutral'
		});
	}

	const topUser = top_users[0];
	if (topUser) {
		items.push({
			text: `${topUser.name} leads in activity with ${topUser.events} logged events`,
			type: 'positive'
		});
	}

	if (items.length === 0) {
		items.push({ text: 'No audit log data available for this period', type: 'neutral' });
	}
	return items;
}
