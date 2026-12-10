import { DMV_LOGO_BASE64 } from '$lib/assets/dmv-logo-base64';
import { getClientDisplayName } from '$lib/features/clients/types';
import { clientReportHighlights } from '../analysis';
import { formatTrendMonth } from '../presets';
import { formatPdfCompact, formatPdfCurrency, type ClientReport } from '../types';
import { PdfReportBuilder } from './builder';
import type { PdfMeta } from './filings';

/** Builds & downloads the individual Client Report PDF (profile + filings + billing + deadlines). */
export async function buildClientPdf(report: ClientReport, meta: PdfMeta): Promise<void> {
	const { company, client, current, billing, deadlines, trend } = report;
	const clientName = getClientDisplayName(client);
	const clientType = client.is_individual ? 'Individual' : 'Company';

	const builder = new PdfReportBuilder();
	builder.addHeader({
		companyName: company.company_name,
		subtitle: `Client Report - ${clientName}`,
		periodLabel: meta.periodLabel,
		generatedAt: meta.generatedAt,
		logoBase64: DMV_LOGO_BASE64
	});

	builder.addSummaryCards([
		{
			label: 'Total Filings',
			value: String(current.total_filings),
			subtitle: 'In the selected period'
		},
		{
			label: 'Total Fees',
			value: formatPdfCompact(current.total_fees),
			subtitle: 'Application fees'
		},
		{
			label: 'Total Invoiced',
			value: formatPdfCompact(billing.total_invoiced),
			subtitle: `${billing.invoice_count} invoice${billing.invoice_count !== 1 ? 's' : ''}`
		},
		{
			label: 'Outstanding Balance',
			value: formatPdfCompact(billing.outstanding_balance),
			subtitle: 'Open receivables'
		}
	]);

	// Client Profile
	builder.addSectionTitle('Client Profile');
	const profileLines: string[] = [`Type: ${clientType}`];
	if (client.email) profileLines.push(`Email: ${client.email}`);
	if (client.mobile_number) profileLines.push(`Mobile: ${client.mobile_number}`);
	if (client.nationality) profileLines.push(`Nationality: ${client.nationality}`);
	if (!client.is_individual && client.tin) profileLines.push(`TIN: ${client.tin}`);
	if (!client.is_individual && client.business_style)
		profileLines.push(`Business Style: ${client.business_style}`);
	if (client.registered_address) profileLines.push(`Address: ${client.registered_address}`);
	builder.addText(profileLines.join('  |  '));
	builder.addSpacing(4);

	// Filings analysis
	builder.addSectionTitle('Filing Analysis');
	if (current.total_filings > 0) {
		const breakdownText =
			current.by_type.length > 0
				? current.by_type
						.map((t) => `${t.name} (${t.filings} filing${t.filings !== 1 ? 's' : ''})`)
						.join(', ')
				: 'no IP-type breakdown available';
		builder.addText(
			`During ${meta.periodLabel}, ${clientName} recorded ${current.total_filings} filing${current.total_filings !== 1 ? 's' : ''} totalling ${formatPdfCurrency(current.total_fees)} in application fees. Breakdown by IP type: ${breakdownText}.`
		);
	} else {
		builder.addText(`No filing activity was recorded for ${clientName} during this period.`);
	}
	builder.addSpacing(4);

	// Filing table by type
	if (current.by_type.length > 0) {
		builder.addTable({
			title: 'Filings by IP Type',
			columns: [
				{ header: 'IP Type', key: 'name' },
				{ header: 'Filings', key: 'count', align: 'right', widthFraction: 0.2 }
			],
			rows: current.by_type.map((t) => ({ name: t.name, count: String(t.filings) }))
		});
	}

	// Status table
	if (current.by_status.length > 0) {
		builder.addTable({
			title: 'Filings by Status',
			columns: [
				{ header: 'Status', key: 'status' },
				{ header: 'Count', key: 'count', align: 'right', widthFraction: 0.2 }
			],
			rows: current.by_status.map((s) => ({ status: s.status, count: String(s.count) }))
		});
	}

	// Billing analysis
	builder.addSectionTitle('Billing Analysis');
	builder.addText(
		`Total invoiced during the period was ${formatPdfCurrency(billing.total_invoiced)} across ${billing.invoice_count} invoice${billing.invoice_count !== 1 ? 's' : ''}, with ${formatPdfCurrency(billing.total_paid)} in payments received. The client's current outstanding balance is ${formatPdfCurrency(billing.outstanding_balance)}.`
	);
	builder.addSpacing(4);

	// Trend
	builder.addSectionTitle('Historical Trend Analysis');
	if (trend.length > 0) {
		const chronological = trend.map((t) => `${formatTrendMonth(t.month)}: ${t.filings}`).join(', ');
		builder.addText(`Monthly filing volume over the trailing six months was: ${chronological}.`);
	} else {
		builder.addText('Insufficient historical data is available to generate a trend analysis.');
	}
	builder.addSpacing(4);

	// Deadlines
	builder.addSectionTitle('Deadlines in Period');
	if (deadlines.length > 0) {
		builder.addTable({
			title: 'Deadlines',
			columns: [
				{ header: 'Application', key: 'title' },
				{ header: 'Type', key: 'type', widthFraction: 0.25 },
				{ header: 'Status', key: 'status', widthFraction: 0.18 },
				{ header: 'Deadline', key: 'deadline', align: 'right', widthFraction: 0.18 }
			],
			rows: deadlines.map((d) => ({
				title: d.application_number
					? `${d.application_number} - ${d.title_of_invention}`
					: d.title_of_invention,
				type: d.type_of_invention,
				status: d.status,
				deadline: d.deadline
			}))
		});
	} else {
		builder.addText('No deadlines fall within the selected period.');
	}

	builder.addHighlights(clientReportHighlights(report));

	builder.addFooter({
		companyName: company.company_name,
		contactInfo: company.contact_info,
		registeredAddress: company.registered_address
	});
	await builder.save(meta.filename);
}
