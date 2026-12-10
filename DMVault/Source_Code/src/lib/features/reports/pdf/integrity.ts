import { DMV_LOGO_BASE64 } from '$lib/assets/dmv-logo-base64';
import { auditHighlights } from '../analysis';
import { formatTrendMonth } from '../presets';
import { SEVERITY_LABELS, type AuditReport } from '../types';
import { PdfReportBuilder } from './builder';
import type { PdfMeta } from './filings';

/** Builds & downloads the Data Integrity & Security Report PDF. */
export async function buildIntegrityPdf(report: AuditReport, meta: PdfMeta): Promise<void> {
	const {
		company,
		total_events: totalEvents,
		danger_events: dangerEvents,
		warning_events: warningEvents,
		notice_events: noticeEvents,
		neutral_events: neutralEvents,
		unique_users: uniqueUsers,
		by_event_type: evtBreakdown,
		top_users: topUsers,
		security_alerts: secEvents,
		trend
	} = report;

	const builder = new PdfReportBuilder();
	builder.addHeader({
		companyName: company.company_name,
		subtitle: 'Data Integrity & Security Report',
		periodLabel: meta.periodLabel,
		generatedAt: meta.generatedAt,
		logoBase64: DMV_LOGO_BASE64
	});

	builder.addSummaryCards([
		{ label: 'Total Audit Events', value: String(totalEvents), subtitle: 'In selected period' },
		{
			label: 'Danger Events',
			value: String(dangerEvents),
			subtitle:
				totalEvents > 0
					? `${((dangerEvents / totalEvents) * 100).toFixed(1)}% of total`
					: 'No events'
		},
		{
			label: 'Warning Events',
			value: String(warningEvents),
			subtitle:
				totalEvents > 0
					? `${((warningEvents / totalEvents) * 100).toFixed(1)}% of total`
					: 'No events'
		},
		{ label: 'Active Users', value: String(uniqueUsers), subtitle: 'Users with logged activity' }
	]);

	// Narrative Analysis: Severity Distribution
	builder.addSectionTitle('Security Severity Analysis');
	if (totalEvents > 0) {
		const dangerPct = ((dangerEvents / totalEvents) * 100).toFixed(1);
		const warningPct = ((warningEvents / totalEvents) * 100).toFixed(1);

		builder.addText(
			`During the audit period, a total of ${totalEvents} security and system events were logged. The severity breakdown shows ${dangerEvents} danger-level events (${dangerPct}%) and ${warningEvents} warning-level events (${warningPct}%), with the remaining events classified as Notice (${noticeEvents}) or Neutral (${neutralEvents}).`
		);

		if (dangerEvents > 0) {
			builder.addText(
				`WARNING: The detection of ${dangerEvents} danger-level events indicates potential security vulnerabilities or critical system actions that require immediate administrator attention and review.`
			);
		} else {
			builder.addText(
				`The absence of danger-level events indicates a secure and stable operational state, with zero critical system threats logged during this timeframe.`
			);
		}
	} else {
		builder.addText('No audit log entries were recorded in the selected period.');
	}
	builder.addSpacing(4);

	// Narrative Analysis: Event Types
	builder.addSectionTitle('System Activity & Operations');
	if (totalEvents > 0 && evtBreakdown.length > 0) {
		const topEvt = evtBreakdown[0];
		const topEvtPct = ((topEvt.count / totalEvents) * 100).toFixed(1);
		const eventListText = evtBreakdown
			.slice(0, 3)
			.map(
				(e) =>
					`"${e.event}" (${e.count} event${e.count !== 1 ? 's' : ''}, ${((e.count / totalEvents) * 100).toFixed(1)}%)`
			)
			.join(', ');

		builder.addText(
			`System event logging captured various categories of administrative and user actions. The most frequent operation types recorded were: ${eventListText}.`
		);
		builder.addText(
			`Operations categorized under "${topEvt.event}" were the most prominent, accounting for ${topEvt.count} logs, or ${topEvtPct}% of the overall audit trail volume.`
		);
	} else {
		builder.addText('No specific event type statistics could be generated.');
	}
	builder.addSpacing(4);

	builder.addTable({
		title: 'Event Type Statistics',
		columns: [
			{ header: 'Event Type', key: 'event' },
			{ header: 'Count', key: 'count', align: 'right', widthFraction: 0.15 },
			{ header: '% of Total', key: 'pct', align: 'right', widthFraction: 0.15 }
		],
		rows: [
			...evtBreakdown.map((e) => ({
				event: e.event,
				count: String(e.count),
				pct: totalEvents > 0 ? `${((e.count / totalEvents) * 100).toFixed(1)}%` : '0.0%'
			})),
			{ event: 'Total', count: String(totalEvents), pct: '100%' }
		]
	});

	// Narrative Analysis: 6-Month Audit Trail Trend
	builder.addSectionTitle('Audit Trail Trend Analysis');
	if (trend.length > 0) {
		const counts = trend.map((t) => t.events);
		const totalTrendCount = counts.reduce((sum, c) => sum + c, 0);
		const avgTrendCount = totalTrendCount / trend.length;
		const maxVal = Math.max(...counts);
		const minVal = Math.min(...counts);

		const maxMonths = trend
			.filter((t) => t.events === maxVal)
			.map((t) => formatTrendMonth(t.month))
			.join(', ');
		const minMonths = trend
			.filter((t) => t.events === minVal)
			.map((t) => formatTrendMonth(t.month))
			.join(', ');
		const chronologicalTrend = trend
			.map((t) => `${formatTrendMonth(t.month)}: ${t.events} event${t.events !== 1 ? 's' : ''}`)
			.join(', ');

		builder.addText(
			`Monitoring the volume of system logs over a six-month window provides baseline data for normal operations. Over this duration, the system registered a total of ${totalTrendCount} audit events, establishing a monthly average of ${avgTrendCount.toFixed(1)} operations.`
		);
		builder.addText(
			`Activity fluctuated between a low of ${minVal} events in ${minMonths} and a peak of ${maxVal} events in ${maxMonths}. The chronological monthly counts are: ${chronologicalTrend}.`
		);
	} else {
		builder.addText('Insufficient historical audit log trend data available.');
	}
	builder.addSpacing(4);

	builder.addTable({
		title: 'User Activity Ranking',
		columns: [
			{ header: 'Rank', key: 'rank', widthFraction: 0.08 },
			{ header: 'User', key: 'name' },
			{ header: 'Role', key: 'role', widthFraction: 0.18 },
			{ header: 'Events', key: 'count', align: 'right', widthFraction: 0.12 },
			{ header: '% of Total', key: 'pct', align: 'right', widthFraction: 0.12 }
		],
		rows: topUsers.map((u, i) => ({
			rank: String(i + 1),
			name: u.name,
			role: u.role,
			count: String(u.events),
			pct: totalEvents > 0 ? `${((u.events / totalEvents) * 100).toFixed(1)}%` : '0.0%'
		}))
	});

	// Security alerts table
	if (secEvents.length > 0) {
		builder.addTable({
			title: 'Security Alerts',
			columns: [
				{ header: 'Timestamp', key: 'time', widthFraction: 0.2 },
				{ header: 'Severity', key: 'severity', widthFraction: 0.12 },
				{ header: 'Event', key: 'event', widthFraction: 0.2 },
				{ header: 'Details', key: 'details' },
				{ header: 'IP', key: 'ip', widthFraction: 0.15 }
			],
			rows: secEvents.map((e) => ({
				time: new Date(e.timestamp).toLocaleString('en-US', {
					month: 'short',
					day: 'numeric',
					hour: 'numeric',
					minute: '2-digit',
					hour12: true
				}),
				severity: SEVERITY_LABELS[e.severity] ?? e.severity,
				event: e.event_type,
				details: e.details,
				ip: e.ip_address ?? 'N/A'
			}))
		});
	}

	builder.addHighlights(auditHighlights(report));

	builder.addFooter({
		companyName: company.company_name,
		contactInfo: company.contact_info,
		registeredAddress: company.registered_address
	});
	await builder.save(meta.filename);
}
