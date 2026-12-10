import { type ClientStatsReport } from '../types';
import { CsvReportBuilder, sharePct, type CsvMeta } from './builder';

/** Builds & downloads the Client Statistics Report CSV (statistics only). */
export async function buildClientsCsv(report: ClientStatsReport, meta: CsvMeta): Promise<void> {
	const {
		company,
		total_clients,
		individual_clients,
		company_clients,
		nationalities,
		top_clients,
		total_filings,
		individual_filings,
		company_filings
	} = report;

	const csv = new CsvReportBuilder();

	// Metadata
	csv.addRow(['Report', 'Client Statistics']);
	csv.addRow(['Company', company.company_name]);
	csv.addRow(['Period', meta.periodLabel]);
	csv.addRow(['Generated', meta.generatedAt]);
	csv.addBlank();

	// Summary
	csv.addSection('Summary');
	csv.addRow(['Metric', 'Value']);
	csv.addRow(['Total Clients', total_clients]);
	csv.addRow(['Individual Clients', individual_clients]);
	csv.addRow(['Company Clients', company_clients]);
	csv.addRow(['Total Filings', total_filings]);
	csv.addRow(['Individual Filings', individual_filings]);
	csv.addRow(['Company Filings', company_filings]);
	csv.addBlank();

	// Nationality ranking
	csv.addSection('Nationality Ranking');
	csv.addRow(['Rank', 'Nationality', 'Clients', 'Share (%)']);
	nationalities.forEach((n, i) => {
		csv.addRow([i + 1, n.nationality, n.clients, sharePct(n.clients, total_clients)]);
	});
	csv.addBlank();

	// Client filing ranking
	csv.addSection('Client Filing Ranking');
	csv.addRow(['Rank', 'Client Name', 'Type', 'Filings', 'Share (%)']);
	top_clients.forEach((c, i) => {
		csv.addRow([i + 1, c.name, c.client_type, c.filings, sharePct(c.filings, total_filings)]);
	});

	csv.download(meta.filename);
}
