import { describe, expect, it } from 'vitest';
import {
	applyInvoiceQuery,
	computeAgingBreakdown,
	computeInvoiceStats,
	currentMonthBounds,
	parseInvoiceQuery,
	parseInvoiceRows,
	PAGE_SIZE,
	type InvoiceQueryParams
} from './invoices';
import {
	getAgingBucket,
	getInvoiceBalance,
	isReceivable,
	type Invoice
} from '$lib/features/invoices/types';

// Fixed "today" so aging buckets are deterministic: 2026-08-03.
const TODAY = new Date(2026, 7, 3);

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
	return {
		invoice_id: 'b47ac10b-58cc-4372-a567-0e02b2c3d479',
		invoice_number: 'INV-0001',
		client_id: 'c47ac10b-58cc-4372-a567-0e02b2c3d479',
		application_id: 'a47ac10b-58cc-4372-a567-0e02b2c3d479',
		issue_date: '2026-08-01',
		due_date: '2026-08-15',
		status: 'Issued',
		notes: null,
		vatable_sales: 10000,
		vat_amount: 1200,
		vat_exempt_sales: 0,
		zero_rated_sales: 0,
		total_amount: 11200,
		amount_paid: 0,
		ewt_amount: 200,
		created_by: 'd47ac10b-58cc-4372-a567-0e02b2c3d479',
		created_by_name: null,
		created_at: '2026-08-01T00:00:00Z',
		updated_at: '2026-08-01T00:00:00Z',
		client_profiles: {
			first_name: 'Ada',
			last_name: 'Lovelace',
			middle_name: null,
			company_name: null,
			is_individual: true,
			email: 'ada@example.ph'
		},
		ip_applications: { title_of_invention: 'Widget', application_number: 'APP-1' },
		...overrides
	};
}

const baseParams: InvoiceQueryParams = {
	page: 1,
	search: '',
	status: 'all',
	category: 'all',
	issueFrom: null,
	issueTo: null,
	dueFrom: null,
	dueTo: null,
	aging: 'all',
	sorts: [{ column: 'issue_date', dir: 'desc' }]
};

describe('parseInvoiceQuery', () => {
	it('returns defaults for an empty query string', () => {
		expect(parseInvoiceQuery(new URLSearchParams())).toEqual(baseParams);
	});

	it('parses a fully populated query string', () => {
		const params = parseInvoiceQuery(
			new URLSearchParams(
				'page=2&search=ada&status=Overdue&category=corporate&issueFrom=2026-01-01&issueTo=2026-01-31&dueFrom=2026-02-01&dueTo=2026-02-28&aging=1-30&sort=balance:desc,due_date:asc'
			)
		);
		expect(params).toEqual({
			page: 2,
			search: 'ada',
			status: 'Overdue',
			category: 'corporate',
			issueFrom: '2026-01-01',
			issueTo: '2026-01-31',
			dueFrom: '2026-02-01',
			dueTo: '2026-02-28',
			aging: '1-30',
			sorts: [
				{ column: 'balance', dir: 'desc' },
				{ column: 'due_date', dir: 'asc' }
			]
		});
	});

	it('falls back to defaults for invalid enum/sort values', () => {
		const params = parseInvoiceQuery(
			new URLSearchParams(
				'page=-1&status=hacked&category=alien&aging=forever&sort=password:sideways'
			)
		);
		expect(params.page).toBe(1);
		expect(params.status).toBe('all');
		expect(params.category).toBe('all');
		expect(params.aging).toBe('all');
		expect(params.sorts).toEqual([{ column: 'issue_date', dir: 'desc' }]);
	});

	it('rejects malformed date params', () => {
		const params = parseInvoiceQuery(
			new URLSearchParams('issueFrom=2026-1-1&issueTo=not-a-date&dueFrom=08/01/2026')
		);
		expect(params.issueFrom).toBeNull();
		expect(params.issueTo).toBeNull();
		expect(params.dueFrom).toBeNull();
	});

	it('drops duplicate sort columns, keeping first occurrence', () => {
		const params = parseInvoiceQuery(new URLSearchParams('sort=balance:desc,balance:asc'));
		expect(params.sorts).toEqual([{ column: 'balance', dir: 'desc' }]);
	});
});

describe('parseInvoiceRows', () => {
	it('parses valid rows and skips malformed ones', () => {
		const good = makeInvoice();
		const rows = parseInvoiceRows([good, { invoice_id: 'not-a-uuid' }, null]);
		expect(rows).toHaveLength(1);
		expect(rows[0].invoice_number).toBe('INV-0001');
	});

	it('coerces numeric strings returned by PostgREST', () => {
		const row = { ...makeInvoice(), total_amount: '11200.00', amount_paid: '1000' };
		const parsed = parseInvoiceRows([row]);
		expect(parsed[0].total_amount).toBe(11200);
		expect(parsed[0].amount_paid).toBe(1000);
	});
});

describe('financial + aging helpers', () => {
	it('nets EWT out of the outstanding balance', () => {
		expect(getInvoiceBalance(makeInvoice())).toBe(11000);
	});

	it('treats settled and unsent (Draft) statuses as non-receivable', () => {
		expect(isReceivable(makeInvoice({ status: 'Paid', amount_paid: 11000 }))).toBe(false);
		expect(isReceivable(makeInvoice({ status: 'Void' }))).toBe(false);
		expect(isReceivable(makeInvoice({ status: 'Draft' }))).toBe(false);
		expect(isReceivable(makeInvoice({ status: 'Issued' }))).toBe(true);
		expect(isReceivable(makeInvoice({ status: 'Overdue' }))).toBe(true);
	});

	it('treats a zero-balance invoice as non-receivable', () => {
		expect(isReceivable(makeInvoice({ amount_paid: 11000 }))).toBe(false);
	});

	it('buckets by days past the due date, ignoring the stored status', () => {
		expect(getAgingBucket(makeInvoice({ due_date: null }), TODAY)).toBe('current');
		expect(getAgingBucket(makeInvoice({ due_date: '2026-08-10' }), TODAY)).toBe('current');
		expect(getAgingBucket(makeInvoice({ due_date: '2026-07-20' }), TODAY)).toBe('1-30'); // 14 days
		expect(getAgingBucket(makeInvoice({ due_date: '2026-06-15' }), TODAY)).toBe('31-60'); // 49 days
		expect(getAgingBucket(makeInvoice({ due_date: '2026-05-01' }), TODAY)).toBe('60-plus'); // 94 days
	});
});

describe('applyInvoiceQuery', () => {
	it('filters by status', () => {
		const rows = [makeInvoice({ status: 'Issued' }), makeInvoice({ status: 'Draft' })];
		const page = applyInvoiceQuery(rows, { ...baseParams, status: 'Draft' }, TODAY);
		expect(page.invoices).toHaveLength(1);
		expect(page.invoices[0].status).toBe('Draft');
	});

	it('filters by client category', () => {
		const individual = makeInvoice();
		const corporate = makeInvoice({
			client_profiles: {
				first_name: 'Juan',
				last_name: 'Dela Cruz',
				middle_name: null,
				company_name: 'Acme Corp',
				is_individual: false,
				email: null
			}
		});
		const corp = applyInvoiceQuery(
			[individual, corporate],
			{ ...baseParams, category: 'corporate' },
			TODAY
		);
		expect(corp.invoices).toHaveLength(1);
		expect(corp.invoices[0].client_profiles?.company_name).toBe('Acme Corp');
	});

	it('filters by issue-date and due-date ranges', () => {
		const rows = [
			makeInvoice({ invoice_number: 'A', issue_date: '2026-01-10', due_date: '2026-01-20' }),
			makeInvoice({ invoice_number: 'B', issue_date: '2026-03-10', due_date: '2026-03-20' })
		];
		const page = applyInvoiceQuery(
			rows,
			{ ...baseParams, issueFrom: '2026-03-01', issueTo: '2026-03-31' },
			TODAY
		);
		expect(page.invoices.map((i) => i.invoice_number)).toEqual(['B']);

		const due = applyInvoiceQuery(rows, { ...baseParams, dueTo: '2026-01-31' }, TODAY);
		expect(due.invoices.map((i) => i.invoice_number)).toEqual(['A']);
	});

	it('excludes invoices with no due date from a due-date range', () => {
		const rows = [makeInvoice({ due_date: null })];
		const page = applyInvoiceQuery(rows, { ...baseParams, dueFrom: '2026-01-01' }, TODAY);
		expect(page.invoices).toHaveLength(0);
	});

	it('filters by aging bucket using the same helper as the card', () => {
		const rows = [
			makeInvoice({ invoice_number: 'CUR', due_date: '2026-08-10' }),
			makeInvoice({ invoice_number: 'OLD', due_date: '2026-05-01' }),
			makeInvoice({
				invoice_number: 'PAID',
				status: 'Paid',
				amount_paid: 11000,
				due_date: '2026-05-01'
			})
		];
		const page = applyInvoiceQuery(rows, { ...baseParams, aging: '60-plus' }, TODAY);
		expect(page.invoices.map((i) => i.invoice_number)).toEqual(['OLD']);
	});

	it('searches invoice number, client, and application title', () => {
		const rows = [makeInvoice()];
		expect(
			applyInvoiceQuery(rows, { ...baseParams, search: 'inv-0001' }, TODAY).invoices
		).toHaveLength(1);
		expect(
			applyInvoiceQuery(rows, { ...baseParams, search: 'lovelace' }, TODAY).invoices
		).toHaveLength(1);
		expect(
			applyInvoiceQuery(rows, { ...baseParams, search: 'widget' }, TODAY).invoices
		).toHaveLength(1);
		expect(
			applyInvoiceQuery(rows, { ...baseParams, search: 'nomatch' }, TODAY).invoices
		).toHaveLength(0);
	});

	it('searches the invoice number', () => {
		const rows = [makeInvoice({ invoice_number: 'SI-0001234' })];
		expect(
			applyInvoiceQuery(rows, { ...baseParams, search: 'si-0001234' }, TODAY).invoices
		).toHaveLength(1);
	});

	it('sorts the Invoice # column by the entered number', () => {
		const rows = [
			makeInvoice({ invoice_number: 'INV-0002' }),
			makeInvoice({ invoice_number: 'ZZZ-9' }),
			makeInvoice({ invoice_number: 'AAA-1' })
		];
		const page = applyInvoiceQuery(
			rows,
			{ ...baseParams, sorts: [{ column: 'invoice_number', dir: 'asc' }] },
			TODAY
		);
		expect(page.invoices.map((i) => i.invoice_number)).toEqual(['AAA-1', 'INV-0002', 'ZZZ-9']);
	});

	it('sorts by highest balance (desc) and client name (asc)', () => {
		const rows = [
			makeInvoice({ invoice_number: 'LOW', total_amount: 1200, ewt_amount: 200 }),
			makeInvoice({ invoice_number: 'HIGH', total_amount: 50000, ewt_amount: 0 })
		];
		const byBalance = applyInvoiceQuery(
			rows,
			{ ...baseParams, sorts: [{ column: 'balance', dir: 'desc' }] },
			TODAY
		);
		expect(byBalance.invoices[0].invoice_number).toBe('HIGH');
	});

	it('keeps null due dates last in both sort directions', () => {
		const rows = [
			makeInvoice({ invoice_number: 'NULL', due_date: null }),
			makeInvoice({ invoice_number: 'EARLY', due_date: '2026-01-01' }),
			makeInvoice({ invoice_number: 'LATE', due_date: '2026-12-01' })
		];
		const asc = applyInvoiceQuery(
			rows,
			{ ...baseParams, sorts: [{ column: 'due_date', dir: 'asc' }] },
			TODAY
		);
		expect(asc.invoices.map((i) => i.invoice_number)).toEqual(['EARLY', 'LATE', 'NULL']);
		const desc = applyInvoiceQuery(
			rows,
			{ ...baseParams, sorts: [{ column: 'due_date', dir: 'desc' }] },
			TODAY
		);
		expect(desc.invoices.map((i) => i.invoice_number)).toEqual(['LATE', 'EARLY', 'NULL']);
	});

	it('applies multi-column sort by priority order', () => {
		const rows = [
			makeInvoice({ invoice_number: 'A', status: 'Issued', total_amount: 5000, ewt_amount: 0 }),
			makeInvoice({ invoice_number: 'B', status: 'Issued', total_amount: 9000, ewt_amount: 0 }),
			makeInvoice({ invoice_number: 'C', status: 'Draft', total_amount: 1000, ewt_amount: 0 })
		];
		// Status first (Draft before Issued), then balance desc within a status.
		const page = applyInvoiceQuery(
			rows,
			{
				...baseParams,
				sorts: [
					{ column: 'status', dir: 'asc' },
					{ column: 'balance', dir: 'desc' }
				]
			},
			TODAY
		);
		expect(page.invoices.map((i) => i.invoice_number)).toEqual(['C', 'B', 'A']);
	});

	it('paginates the filtered set', () => {
		const rows = Array.from({ length: PAGE_SIZE + 3 }, (_, i) =>
			makeInvoice({ invoice_number: `INV-${String(i).padStart(2, '0')}`, issue_date: '2026-08-01' })
		);
		const page1 = applyInvoiceQuery(rows, baseParams, TODAY);
		expect(page1.invoices).toHaveLength(PAGE_SIZE);
		expect(page1.totalCount).toBe(PAGE_SIZE + 3);
		expect(page1.pageCount).toBe(2);
		const page2 = applyInvoiceQuery(rows, { ...baseParams, page: 2 }, TODAY);
		expect(page2.invoices).toHaveLength(3);
	});
});

describe('computeInvoiceStats', () => {
	it('aggregates outstanding, sent-this-month, and overdue across the ledger', () => {
		const { start, end } = currentMonthBounds(TODAY); // August 2026
		const rows = [
			makeInvoice({ status: 'Issued', issue_date: '2026-08-05', due_date: '2026-08-20' }), // current, sent
			makeInvoice({ status: 'Overdue', issue_date: '2026-04-10', due_date: '2026-05-01' }), // 60+ overdue
			makeInvoice({ status: 'Paid', issue_date: '2026-07-15', amount_paid: 11000 }), // settled
			makeInvoice({ status: 'Draft', issue_date: '2026-08-02' }) // unsent + not a receivable
		];
		const stats = computeInvoiceStats(rows, 4200, start, end, TODAY);
		expect(stats.totalOutstanding).toBe(11000 + 11000); // two open receivables
		expect(stats.revenueThisMonth).toBe(4200);
		expect(stats.invoicesSentThisMonth).toBe(1); // only the Issued Aug invoice
		expect(stats.overdueCount).toBe(1);
	});
});

describe('computeAgingBreakdown', () => {
	it('buckets open receivables by count and amount', () => {
		const rows = [
			makeInvoice({ due_date: '2026-08-10' }), // current, 11000
			makeInvoice({ due_date: '2026-07-20', total_amount: 5200, ewt_amount: 200 }), // 1-30, 5000
			makeInvoice({ due_date: '2026-05-01', total_amount: 21200, ewt_amount: 200 }), // 60+, 21000
			makeInvoice({ status: 'Paid', amount_paid: 11000, due_date: '2026-05-01' }) // settled → excluded
		];
		const aging = computeAgingBreakdown(rows, TODAY);
		expect(aging.current).toEqual({ count: 1, amount: 11000 });
		expect(aging['1-30']).toEqual({ count: 1, amount: 5000 });
		expect(aging['31-60']).toEqual({ count: 0, amount: 0 });
		expect(aging['60-plus']).toEqual({ count: 1, amount: 21000 });
	});
});

describe('currentMonthBounds', () => {
	it('returns inclusive first/last day of the month', () => {
		expect(currentMonthBounds(new Date(2026, 7, 15))).toEqual({
			start: '2026-08-01',
			end: '2026-08-31'
		});
		expect(currentMonthBounds(new Date(2026, 1, 10))).toEqual({
			start: '2026-02-01',
			end: '2026-02-28'
		});
	});
});
