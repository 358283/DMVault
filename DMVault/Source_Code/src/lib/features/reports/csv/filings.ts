import { avgRevenuePerFiling, computeTypeBreakdown } from '../analysis';
import { formatTrendMonth } from '../presets';
import { pctChange, type FilingsReport } from '../types';
import { CsvReportBuilder, money, sharePct, type CsvMeta } from './builder';

/** Builds & downloads the Monthly Filing Report CSV (statistics only). */
export async function buildFilingsCsv(report: FilingsReport, meta: CsvMeta): Promise<void> {
	const { company, current, previous, trend } = report;
	const totalFilings = current.total_filings;
	const prevFilings = previous.total_filings;
	const totalRevenue = current.total_revenue;
	const prevRevenue = previous.total_revenue;
	const avgRevenue = avgRevenuePerFiling(report);
	const entries = computeTypeBreakdown(report);
	const filingsTrend = pctChange(totalFilings, prevFilings).value;
	const revenueTrend = pctChange(totalRevenue, prevRevenue).value;

	const csv = new CsvReportBuilder();

	// Metadata
	csv.addRow(['Report', 'Monthly Filing Report']);
	csv.addRow(['Company', company.company_name]);
	csv.addRow(['Period', meta.periodLabel]);
	csv.addRow(['Generated', meta.generatedAt]);
	csv.addBlank();

	// Summary
	csv.addSection('Summary');
	csv.addRow(['Metric', 'Value']);
	csv.addRow(['Total Filings', totalFilings]);
	csv.addRow(['Total Filings (Previous Period)', prevFilings]);
	csv.addRow(['Filings Change', filingsTrend]);
	csv.addRow(['Total Revenue (PHP)', money(totalRevenue)]);
	csv.addRow(['Total Revenue Previous (PHP)', money(prevRevenue)]);
	csv.addRow(['Revenue Change', revenueTrend]);
	csv.addRow(['Avg Revenue per Filing (PHP)', money(avgRevenue)]);
	csv.addBlank();

	// Filings by IP type
	csv.addSection('Filings by IP Type');
	csv.addRow(['IP Type', 'Filings', 'Revenue (PHP)', 'Avg per Filing (PHP)', 'Share (%)']);
	for (const e of entries) {
		csv.addRow([
			e.name,
			e.filings,
			money(e.revenue),
			money(e.filings > 0 ? e.revenue / e.filings : 0),
			sharePct(e.filings, totalFilings)
		]);
	}
	csv.addRow(['Total', totalFilings, money(totalRevenue), money(avgRevenue), '100.0']);
	csv.addBlank();

	// 6-month trend
	csv.addSection('Monthly Trend');
	csv.addRow(['Month', 'Filings']);
	for (const t of trend) {
		csv.addRow([formatTrendMonth(t.month), t.filings]);
	}

	csv.download(meta.filename);
}
