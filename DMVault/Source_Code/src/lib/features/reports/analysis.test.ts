import { describe, expect, it } from 'vitest';
import {
	auditHighlights,
	avgRevenuePerFiling,
	clientReportHighlights,
	clientStatsHighlights,
	computeTypeBreakdown,
	filingsHighlights
} from './analysis';
import type { AuditReport, ClientReport, ClientStatsReport, FilingsReport } from './types';

const COMPANY = { company_name: 'DMV', contact_info: 'c@dmv.ph', registered_address: 'Manila' };

function makeFilings(overrides: Partial<FilingsReport['current']> = {}): FilingsReport {
	return {
		company: COMPANY,
		range: { from: '2026-08-01', to: '2026-08-31' },
		previous_range: { from: '2026-07-01', to: '2026-07-31' },
		current: {
			total_filings: 4,
			total_revenue: 100_000,
			by_type: [
				{ name: 'Invention', filings: 3 },
				{ name: 'Trademark', filings: 1 }
			],
			...overrides
		},
		previous: { total_filings: 2, total_revenue: 50_000 },
		trend: []
	};
}

describe('computeTypeBreakdown', () => {
	it('allocates revenue proportionally to filing share', () => {
		const breakdown = computeTypeBreakdown(makeFilings());
		expect(breakdown).toHaveLength(2);
		expect(breakdown[0]).toMatchObject({ name: 'Invention', filings: 3, sharePct: 75 });
		expect(breakdown[0].revenue).toBeCloseTo(75_000);
		expect(breakdown[1].revenue).toBeCloseTo(25_000);
	});

	it('returns zero revenue when there are no filings', () => {
		const breakdown = computeTypeBreakdown(
			makeFilings({ total_filings: 0, total_revenue: 0, by_type: [] })
		);
		expect(breakdown).toEqual([]);
	});
});

describe('avgRevenuePerFiling', () => {
	it('divides revenue by filings', () => {
		expect(avgRevenuePerFiling(makeFilings())).toBe(25_000);
	});

	it('returns 0 when there are no filings', () => {
		expect(avgRevenuePerFiling(makeFilings({ total_filings: 0 }))).toBe(0);
	});
});

describe('filingsHighlights', () => {
	it('reports growth with the leading type', () => {
		const items = filingsHighlights(makeFilings());
		expect(items.some((h) => h.type === 'positive' && h.text.includes('Filings increased'))).toBe(
			true
		);
		expect(items.some((h) => h.text.includes('Invention applications lead'))).toBe(true);
	});

	it('reports declines as negative', () => {
		const report = makeFilings({ total_filings: 1, total_revenue: 10_000 });
		const items = filingsHighlights(report);
		expect(items.some((h) => h.type === 'negative' && h.text.includes('Filings decreased'))).toBe(
			true
		);
		expect(items.some((h) => h.type === 'negative' && h.text.includes('Revenue declined'))).toBe(
			true
		);
	});

	it('falls back when nothing changed and no types exist', () => {
		const report = makeFilings({ total_filings: 2, total_revenue: 50_000, by_type: [] });
		const items = filingsHighlights(report);
		expect(items).toHaveLength(1);
		expect(items[0].text).toBe('No significant changes detected this period');
	});
});

describe('clientStatsHighlights', () => {
	const base: ClientStatsReport = {
		company: COMPANY,
		total_clients: 10,
		individual_clients: 6,
		company_clients: 4,
		nationalities: [{ nationality: 'Filipino', clients: 8 }],
		top_clients: [{ name: 'Acme Corp', client_type: 'Company', filings: 12 }],
		total_filings: 20,
		individual_filings: 8,
		company_filings: 12
	};

	it('summarizes the client base, top nationality, and top client', () => {
		const items = clientStatsHighlights(base);
		expect(items.some((h) => h.text.includes('60% of the total client base'))).toBe(true);
		expect(items.some((h) => h.text.includes('Filipino nationals account for 80%'))).toBe(true);
		expect(items.some((h) => h.text.includes('Acme Corp leads with 12'))).toBe(true);
	});

	it('computes the company-vs-individual filing ratio', () => {
		const items = clientStatsHighlights(base);
		// avgCompany = 12/4 = 3, avgIndividual = 8/6 ≈ 1.33 → 2.3x
		expect(items.some((h) => h.text.includes('2.3x more applications'))).toBe(true);
	});

	it('falls back with an empty client base', () => {
		const items = clientStatsHighlights({
			...base,
			total_clients: 0,
			individual_clients: 0,
			company_clients: 0,
			nationalities: [],
			top_clients: [],
			total_filings: 0,
			individual_filings: 0,
			company_filings: 0
		});
		expect(items).toHaveLength(1);
		expect(items[0].text).toBe('No client data available for analysis');
	});
});

describe('clientReportHighlights', () => {
	function makeClientReport(overrides: Partial<ClientReport> = {}): ClientReport {
		return {
			company: COMPANY,
			client: {
				client_id: '123e4567-e89b-12d3-a456-426614174000',
				is_individual: false,
				first_name: 'Ada',
				middle_name: null,
				last_name: 'Lovelace',
				email: 'ada@example.com',
				mobile_number: null,
				nationality: 'British',
				company_name: 'Analytical Engines Ltd',
				tin: null,
				business_style: null,
				registered_address: null,
				created_at: '2026-01-01T00:00:00.000Z'
			},
			range: { from: '2026-08-01', to: '2026-08-31' },
			current: {
				total_filings: 5,
				total_fees: 50_000,
				by_type: [{ name: 'Invention', filings: 3 }],
				by_status: [{ status: 'Drafting', count: 3 }]
			},
			billing: {
				total_invoiced: 40_000,
				total_paid: 20_000,
				outstanding_balance: 10_000,
				invoice_count: 2
			},
			deadlines: [
				{
					application_id: 'a0000000-0000-4000-8000-000000000001',
					application_number: null,
					title_of_invention: 'Widget',
					type_of_invention: 'Invention',
					status: 'Filing',
					deadline: '2026-08-15'
				}
			],
			trend: [],
			...overrides
		};
	}

	it('flags the leading type, outstanding balance, and deadlines', () => {
		const items = clientReportHighlights(makeClientReport());
		expect(items.some((h) => h.text.includes('Invention leads with 3'))).toBe(true);
		expect(items.some((h) => h.type === 'negative' && h.text.includes('Outstanding balance'))).toBe(
			true
		);
		expect(items.some((h) => h.text.includes('1 deadline'))).toBe(true);
	});

	it('reports no outstanding balance as positive when invoiced', () => {
		const items = clientReportHighlights(
			makeClientReport({
				billing: { total_invoiced: 1, total_paid: 1, outstanding_balance: 0, invoice_count: 1 }
			})
		);
		expect(
			items.some((h) => h.type === 'positive' && h.text.includes('No outstanding balance'))
		).toBe(true);
	});

	it('falls back with no activity', () => {
		const items = clientReportHighlights(
			makeClientReport({
				current: { total_filings: 0, total_fees: 0, by_type: [], by_status: [] },
				billing: { total_invoiced: 0, total_paid: 0, outstanding_balance: 0, invoice_count: 0 },
				deadlines: []
			})
		);
		expect(items).toHaveLength(1);
		expect(items[0].text).toBe('No activity recorded for this client in the selected period');
	});
});

describe('auditHighlights', () => {
	const base: AuditReport = {
		company: COMPANY,
		range: { from: '2026-08-01', to: '2026-08-31' },
		total_events: 50,
		danger_events: 0,
		warning_events: 2,
		notice_events: 40,
		neutral_events: 8,
		unique_users: 4,
		by_event_type: [{ event: 'Logged In', count: 25 }],
		top_users: [{ name: 'J. Sedillo', role: 'System Admin', events: 30 }],
		security_alerts: [],
		trend: []
	};

	it('flags a clean period as positive', () => {
		const items = auditHighlights(base);
		expect(items.some((h) => h.type === 'positive' && h.text.includes('No danger-level'))).toBe(
			true
		);
		expect(items.some((h) => h.text.includes('2 warning-level events'))).toBe(true);
		expect(items.some((h) => h.text.includes('"Logged In" is the most frequent'))).toBe(true);
	});

	it('flags danger events as negative', () => {
		const items = auditHighlights({ ...base, danger_events: 3 });
		expect(items.some((h) => h.type === 'negative' && h.text.includes('3 danger-level'))).toBe(
			true
		);
	});
});
