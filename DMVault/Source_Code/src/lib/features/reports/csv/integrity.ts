import { formatTrendMonth } from '../presets';
import { SEVERITY_LABELS, type AuditReport } from '../types';
import { CsvReportBuilder, sharePct, type CsvMeta } from './builder';

/** Builds & downloads the Data Integrity & Security Report CSV (statistics only). */
export async function buildIntegrityCsv(report: AuditReport, meta: CsvMeta): Promise<void> {
	const {
		company,
		total_events,
		danger_events,
		warning_events,
		notice_events,
		neutral_events,
		unique_users,
		by_event_type,
		top_users,
		security_alerts,
		trend
	} = report;

	const csv = new CsvReportBuilder();

	// Metadata
	csv.addRow(['Report', 'Data Integrity & Security']);
	csv.addRow(['Company', company.company_name]);
	csv.addRow(['Period', meta.periodLabel]);
	csv.addRow(['Generated', meta.generatedAt]);
	csv.addBlank();

	// Summary
	csv.addSection('Summary');
	csv.addRow(['Metric', 'Value']);
	csv.addRow(['Total Audit Events', total_events]);
	csv.addRow(['Danger Events', danger_events]);
	csv.addRow(['Warning Events', warning_events]);
	csv.addRow(['Notice Events', notice_events]);
	csv.addRow(['Neutral Events', neutral_events]);
	csv.addRow(['Active Users', unique_users]);
	csv.addBlank();

	// Event type statistics
	csv.addSection('Event Type Statistics');
	csv.addRow(['Event Type', 'Count', 'Share (%)']);
	for (const e of by_event_type) {
		csv.addRow([e.event, e.count, sharePct(e.count, total_events)]);
	}
	csv.addRow(['Total', total_events, '100.0']);
	csv.addBlank();

	// User activity ranking
	csv.addSection('User Activity Ranking');
	csv.addRow(['Rank', 'User', 'Role', 'Events', 'Share (%)']);
	top_users.forEach((u, i) => {
		csv.addRow([i + 1, u.name, u.role, u.events, sharePct(u.events, total_events)]);
	});
	csv.addBlank();

	// 6-month audit trail trend
	csv.addSection('Audit Trail Trend');
	csv.addRow(['Month', 'Events']);
	for (const t of trend) {
		csv.addRow([formatTrendMonth(t.month), t.events]);
	}

	// Security alerts
	if (security_alerts.length > 0) {
		csv.addBlank();
		csv.addSection('Security Alerts');
		csv.addRow(['Timestamp', 'Severity', 'Event', 'Details', 'IP Address']);
		for (const e of security_alerts) {
			csv.addRow([
				new Date(e.timestamp).toLocaleString('en-US', {
					month: 'short',
					day: 'numeric',
					year: 'numeric',
					hour: 'numeric',
					minute: '2-digit',
					hour12: true
				}),
				SEVERITY_LABELS[e.severity] ?? e.severity,
				e.event_type,
				e.details,
				e.ip_address ?? 'N/A'
			]);
		}
	}

	csv.download(meta.filename);
}
