import { DMV_LOGO_BASE64 } from '$lib/assets/dmv-logo-base64';
import { avgRevenuePerFiling, computeTypeBreakdown, filingsHighlights } from '../analysis';
import { formatTrendMonth } from '../presets';
import { formatPdfCompact, formatPdfCurrency, pctChange, type FilingsReport } from '../types';
import { PdfReportBuilder } from './builder';

export interface PdfMeta {
	periodLabel: string;
	generatedAt: string;
	filename: string;
}

/** Builds & downloads the Monthly Filing Report PDF (narrative + tables). */
export async function buildFilingsPdf(report: FilingsReport, meta: PdfMeta): Promise<void> {
	const { company, current, previous, trend } = report;
	const totalFilings = current.total_filings;
	const prevFilings = previous.total_filings;
	const totalRevenue = current.total_revenue;
	const prevRevenue = previous.total_revenue;
	const avgRevenue = avgRevenuePerFiling(report);
	const entries = computeTypeBreakdown(report);
	const filingsTrend = pctChange(totalFilings, prevFilings);
	const revenueTrend = pctChange(totalRevenue, prevRevenue);

	const builder = new PdfReportBuilder();
	builder.addHeader({
		companyName: company.company_name,
		subtitle: 'Monthly Filing Report',
		periodLabel: meta.periodLabel,
		generatedAt: meta.generatedAt,
		logoBase64: DMV_LOGO_BASE64
	});

	builder.addSummaryCards([
		{
			label: 'Total Filings',
			value: String(totalFilings),
			subtitle: `${filingsTrend.value} vs previous period`
		},
		{
			label: 'Total Revenue',
			value: formatPdfCompact(totalRevenue),
			subtitle: `${revenueTrend.value} vs previous period`
		},
		{
			label: 'Avg Revenue/Filing',
			value: formatPdfCurrency(avgRevenue),
			subtitle: 'Per application'
		}
	]);

	// Narrative Analysis: Filing Breakdown by IP Type
	builder.addSectionTitle('Filing Analysis');
	if (totalFilings > 0) {
		const topType = [...entries].sort((a, b) => b.filings - a.filings)[0];
		const breakdownText = entries
			.map(
				(e) =>
					`${e.name} (${e.filings} filing${e.filings !== 1 ? 's' : ''}, ${e.sharePct.toFixed(1)}%)`
			)
			.join(', ');

		builder.addText(
			`During the period of ${meta.periodLabel}, a total of ${totalFilings} applications were filed. This represents a ${filingsTrend.value} change compared to the previous period's total of ${prevFilings} filings. The applications were distributed across the following intellectual property types: ${breakdownText}.`
		);
		if (topType) {
			builder.addText(
				`The leading category for this period was ${topType.name}, accounting for ${topType.filings} filings, or ${topType.sharePct.toFixed(1)}% of the total volume.`
			);
		}
	} else {
		builder.addText('No filing activity was recorded during this period.');
	}
	builder.addSpacing(4);

	// Narrative Analysis: Revenue Distribution
	builder.addSectionTitle('Revenue Analysis');
	if (totalRevenue > 0) {
		const topRevType = [...entries].sort((a, b) => b.revenue - a.revenue)[0];
		const revenueBreakdownText = entries
			.map(
				(e) =>
					`${e.name} (${formatPdfCurrency(e.revenue)}, ${(totalRevenue > 0 ? (e.revenue / totalRevenue) * 100 : 0).toFixed(1)}%)`
			)
			.join(', ');

		builder.addText(
			`Total revenue generated for this period was ${formatPdfCurrency(totalRevenue)}, which is a ${revenueTrend.value} change compared to ${formatPdfCurrency(prevRevenue)} in the previous period. The average revenue generated per filing was ${formatPdfCurrency(avgRevenue)}.`
		);
		builder.addText(
			`The estimated distribution of revenue by IP type, allocated proportionally based on filing volumes, is as follows: ${revenueBreakdownText}.`
		);
		if (topRevType && topRevType.revenue > 0) {
			builder.addText(
				`The primary source of revenue is estimated to be ${topRevType.name}, contributing ${formatPdfCurrency(topRevType.revenue)} (${(totalRevenue > 0 ? (topRevType.revenue / totalRevenue) * 100 : 0).toFixed(1)}% of the total).`
			);
		}
	} else {
		builder.addText(
			`Total revenue generated for this period was ${formatPdfCurrency(0)}, representing no financial transactions during the selected period.`
		);
	}
	builder.addSpacing(4);

	// Narrative Analysis: 6-Month Filing Trend
	builder.addSectionTitle('Historical Trend Analysis');
	if (trend.length > 0) {
		const counts = trend.map((t) => t.filings);
		const totalTrendCount = counts.reduce((sum, c) => sum + c, 0);
		const avgTrendCount = totalTrendCount / trend.length;
		const maxVal = Math.max(...counts);
		const minVal = Math.min(...counts);

		const maxMonths = trend
			.filter((t) => t.filings === maxVal)
			.map((t) => formatTrendMonth(t.month))
			.join(', ');
		const minMonths = trend
			.filter((t) => t.filings === minVal)
			.map((t) => formatTrendMonth(t.month))
			.join(', ');
		const chronologicalTrend = trend
			.map((t) => `${formatTrendMonth(t.month)}: ${t.filings} filing${t.filings !== 1 ? 's' : ''}`)
			.join(', ');

		builder.addText(
			`An analysis of the six-month filing history provides a broader context for the current period's activity. Over this timeframe, system activity logged a total of ${totalTrendCount} filings, representing a monthly average of ${avgTrendCount.toFixed(1)} filings.`
		);
		builder.addText(
			`Filing volume fluctuated from a minimum of ${minVal} in ${minMonths} to a maximum of ${maxVal} in ${maxMonths}. The recorded monthly filings were: ${chronologicalTrend}.`
		);
	} else {
		builder.addText('Insufficient historical data is available to generate a trend analysis.');
	}
	builder.addSpacing(4);

	// Detailed statistics table
	builder.addTable({
		title: 'Detailed Statistics',
		columns: [
			{ header: 'IP Type', key: 'name' },
			{ header: 'Filings', key: 'count', align: 'right' },
			{ header: 'Revenue', key: 'revenue', align: 'right' },
			{ header: 'Avg/Filing', key: 'avg', align: 'right' },
			{ header: '% of Total', key: 'pct', align: 'right' }
		],
		rows: [
			...entries.map((e) => ({
				name: e.name,
				count: String(e.filings),
				revenue: formatPdfCurrency(e.revenue),
				avg: formatPdfCurrency(e.filings > 0 ? e.revenue / e.filings : 0),
				pct: `${e.sharePct.toFixed(1)}%`
			})),
			{
				name: 'Total',
				count: String(totalFilings),
				revenue: formatPdfCurrency(totalRevenue),
				avg: formatPdfCurrency(avgRevenue),
				pct: '100%'
			}
		]
	});

	builder.addHighlights(filingsHighlights(report));

	builder.addFooter({
		companyName: company.company_name,
		contactInfo: company.contact_info,
		registeredAddress: company.registered_address
	});
	await builder.save(meta.filename);
}
