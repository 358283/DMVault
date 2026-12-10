import { getClientDisplayName } from '$lib/features/clients/types';
import { formatTrendMonth } from '../presets';
import { type ClientReport } from '../types';
import { CsvReportBuilder, money, type CsvMeta } from './builder';

/** Builds & downloads the individual Client Report CSV (statistics only). */
export async function buildClientCsv(report: ClientReport, meta: CsvMeta): Promise<void> {
	const { company, client, current, billing, deadlines, trend } = report;
	const clientName = getClientDisplayName(client);

	const csv = new CsvReportBuilder();

	// Metadata
	csv.addRow(['Report', 'Client Report']);
	csv.addRow(['Client', clientName]);
	csv.addRow(['Company', company.company_name]);
	csv.addRow(['Period', meta.periodLabel]);
	csv.addRow(['Generated', meta.generatedAt]);
	csv.addBlank();

	// Summary
	csv.addSection('Summary');
	csv.addRow(['Metric', 'Value']);
	csv.addRow(['Total Filings', current.total_filings]);
	csv.addRow(['Total Fees (PHP)', money(current.total_fees)]);
	csv.addRow(['Total Invoiced (PHP)', money(billing.total_invoiced)]);
	csv.addRow(['Total Paid (PHP)', money(billing.total_paid)]);
	csv.addRow(['Outstanding Balance (PHP)', money(billing.outstanding_balance)]);
	csv.addRow(['Invoice Count', billing.invoice_count]);
	csv.addBlank();

	// Filings by IP type
	if (current.by_type.length > 0) {
		csv.addSection('Filings by IP Type');
		csv.addRow(['IP Type', 'Filings']);
		for (const t of current.by_type) {
			csv.addRow([t.name, t.filings]);
		}
		csv.addBlank();
	}

	// Filings by status
	if (current.by_status.length > 0) {
		csv.addSection('Filings by Status');
		csv.addRow(['Status', 'Count']);
		for (const s of current.by_status) {
			csv.addRow([s.status, s.count]);
		}
		csv.addBlank();
	}

	// 6-month trend
	csv.addSection('Monthly Trend');
	csv.addRow(['Month', 'Filings']);
	for (const t of trend) {
		csv.addRow([formatTrendMonth(t.month), t.filings]);
	}

	// Deadlines
	if (deadlines.length > 0) {
		csv.addBlank();
		csv.addSection('Deadlines in Period');
		csv.addRow(['Application', 'Type', 'Status', 'Deadline']);
		for (const d of deadlines) {
			csv.addRow([
				d.application_number
					? `${d.application_number} - ${d.title_of_invention}`
					: d.title_of_invention,
				d.type_of_invention,
				d.status,
				d.deadline
			]);
		}
	}

	csv.download(meta.filename);
}
