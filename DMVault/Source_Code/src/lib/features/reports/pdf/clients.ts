import { DMV_LOGO_BASE64 } from '$lib/assets/dmv-logo-base64';
import { clientStatsHighlights } from '../analysis';
import { type ClientStatsReport } from '../types';
import { PdfReportBuilder } from './builder';
import type { PdfMeta } from './filings';

/** Builds & downloads the Client Statistics Report PDF (narrative + tables). */
export async function buildClientsPdf(report: ClientStatsReport, meta: PdfMeta): Promise<void> {
	const {
		company,
		total_clients: totalClients,
		individual_clients: individualClients,
		company_clients: companyClients,
		nationalities,
		top_clients: topClients,
		total_filings: totalFilingsCount
	} = report;

	const builder = new PdfReportBuilder();
	builder.addHeader({
		companyName: company.company_name,
		subtitle: 'Client Statistics Report',
		periodLabel: meta.periodLabel,
		generatedAt: meta.generatedAt,
		logoBase64: DMV_LOGO_BASE64
	});

	builder.addSummaryCards([
		{ label: 'Total Clients', value: String(totalClients), subtitle: 'All registered clients' },
		{
			label: 'Individual Clients',
			value: String(individualClients),
			subtitle:
				totalClients > 0
					? `${((individualClients / totalClients) * 100).toFixed(0)}% of total`
					: '0%'
		},
		{
			label: 'Company Clients',
			value: String(companyClients),
			subtitle:
				totalClients > 0 ? `${((companyClients / totalClients) * 100).toFixed(0)}% of total` : '0%'
		}
	]);

	// Narrative Analysis: Client Type Distribution
	builder.addSectionTitle('Client Type Distribution Analysis');
	if (totalClients > 0) {
		const indPct = ((individualClients / totalClients) * 100).toFixed(1);
		const compPct = ((companyClients / totalClients) * 100).toFixed(1);
		const compositionDesc =
			individualClients > companyClients
				? 'predominantly individual-based'
				: individualClients < companyClients
					? 'predominantly corporate-based'
					: 'balanced between individual and corporate clients';

		builder.addText(
			`As of the selected period, the client database has a total of ${totalClients} registered clients. This client base is comprised of ${individualClients} individual clients (${indPct}%) and ${companyClients} company clients (${compPct}%).`
		);
		builder.addText(
			`This distribution indicates that the firm's client portfolio is ${compositionDesc}, which influences the types of intellectual property filings and the corresponding service engagements.`
		);
	} else {
		builder.addText('No client data is currently registered in the database for analysis.');
	}
	builder.addSpacing(4);

	// Narrative Analysis: Nationality Ranking
	builder.addSectionTitle('Nationality Distribution Analysis');
	if (totalClients > 0 && nationalities.length > 0) {
		const topNat = nationalities[0];
		const topNatPct = ((topNat.clients / totalClients) * 100).toFixed(1);
		const rankingText = nationalities
			.slice(0, 3)
			.map(
				(n) =>
					`${n.nationality} (${n.clients} client${n.clients !== 1 ? 's' : ''}, ${((n.clients / totalClients) * 100).toFixed(1)}%)`
			)
			.join(', ');

		builder.addText(
			`The geographical and national diversity of the client base is represented across various registered nationalities. The top nationalities of registered clients include: ${rankingText}.`
		);
		builder.addText(
			`Clients holding ${topNat.nationality} nationality represent the largest segment, accounting for ${topNat.clients} registered client profiles, or ${topNatPct}% of the overall client base.`
		);
	} else {
		builder.addText('No nationality information is available for registered clients.');
	}
	builder.addSpacing(4);

	builder.addTable({
		title: 'Nationality Ranking',
		columns: [
			{ header: 'Rank', key: 'rank', widthFraction: 0.1 },
			{ header: 'Nationality', key: 'nationality' },
			{ header: 'Clients', key: 'count', align: 'right', widthFraction: 0.15 },
			{ header: '%', key: 'pct', align: 'right', widthFraction: 0.15 }
		],
		rows: nationalities.map((n, i) => ({
			rank: String(i + 1),
			nationality: n.nationality,
			count: String(n.clients),
			pct: totalClients > 0 ? `${((n.clients / totalClients) * 100).toFixed(1)}%` : '0.0%'
		}))
	});

	// Narrative Analysis: Client Filing Ranking
	builder.addSectionTitle('Client Filing Ranking Analysis');
	if (totalFilingsCount > 0 && topClients.length > 0) {
		const topClient = topClients[0];
		const topClientPct = ((topClient.filings / totalFilingsCount) * 100).toFixed(1);
		const topThreeText = topClients
			.slice(0, 3)
			.map(
				(c) =>
					`${c.name} (${c.filings} filing${c.filings !== 1 ? 's' : ''}, ${((c.filings / totalFilingsCount) * 100).toFixed(1)}%)`
			)
			.join(', ');

		builder.addText(
			`An analysis of filing activity per client shows that ${topClient.name} is the most active client during this period, leading with ${topClient.filings} filings, representing ${topClientPct}% of all applications. The top contributors are: ${topThreeText}.`
		);
		builder.addText(
			`These primary contributors account for a significant portion of the total volume, demonstrating their pivotal role in the firm's overall intellectual property filing pipeline.`
		);
	} else {
		builder.addText('No client filing activity was recorded during this period.');
	}
	builder.addSpacing(4);

	builder.addTable({
		title: 'Client Filing Ranking',
		columns: [
			{ header: 'Rank', key: 'rank', widthFraction: 0.08 },
			{ header: 'Client Name', key: 'name' },
			{ header: 'Type', key: 'type', widthFraction: 0.15 },
			{ header: 'Filings', key: 'count', align: 'right', widthFraction: 0.12 },
			{ header: '% of Total', key: 'pct', align: 'right', widthFraction: 0.12 }
		],
		rows: topClients.map((c, i) => ({
			rank: String(i + 1),
			name: c.name,
			type: c.client_type,
			count: String(c.filings),
			pct: totalFilingsCount > 0 ? `${((c.filings / totalFilingsCount) * 100).toFixed(1)}%` : '0.0%'
		}))
	});

	builder.addHighlights(clientStatsHighlights(report));

	builder.addFooter({
		companyName: company.company_name,
		contactInfo: company.contact_info,
		registeredAddress: company.registered_address
	});
	await builder.save(meta.filename);
}
