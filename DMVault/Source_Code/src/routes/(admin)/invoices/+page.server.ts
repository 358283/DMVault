import type { PageServerLoad } from './$types';
import {
	applyInvoiceQuery,
	computeAgingBreakdown,
	computeInvoiceStats,
	currentMonthBounds,
	fetchInvoices,
	fetchMonthlyRevenue,
	parseInvoiceQuery,
	PAGE_SIZE
} from '$lib/server/queries/invoices';
import type { AgingBreakdown, InvoiceStats } from '$lib/features/invoices/types';

const EMPTY_STATS: InvoiceStats = {
	totalOutstanding: 0,
	revenueThisMonth: 0,
	invoicesSentThisMonth: 0,
	overdueCount: 0
};

const EMPTY_AGING: AgingBreakdown = {
	current: { count: 0, amount: 0 },
	'1-30': { count: 0, amount: 0 },
	'31-60': { count: 0, amount: 0 },
	'60-plus': { count: 0, amount: 0 }
};

export const load = (async ({ url, depends, locals: { supabase } }) => {
	depends('db:invoices');

	const params = parseInvoiceQuery(url.searchParams);
	// One shared "today" so the aging card, the overdue metric, and the table's
	// aging filter all bucket identically.
	const today = new Date();
	const { start, end } = currentMonthBounds(today);
	const monthLabel = today.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

	try {
		const [allInvoices, revenueThisMonth] = await Promise.all([
			fetchInvoices(supabase),
			fetchMonthlyRevenue(supabase, start, end)
		]);

		const page = applyInvoiceQuery(allInvoices, params, today);
		const stats = computeInvoiceStats(allInvoices, revenueThisMonth, start, end, today);
		const aging = computeAgingBreakdown(allInvoices, today);

		return {
			invoices: page.invoices,
			pagination: {
				page: page.page,
				pageCount: page.pageCount,
				totalCount: page.totalCount,
				pageSize: PAGE_SIZE
			},
			filters: params,
			stats,
			aging,
			monthLabel,
			error: null
		};
	} catch {
		return {
			invoices: [],
			pagination: { page: 1, pageCount: 1, totalCount: 0, pageSize: PAGE_SIZE },
			filters: params,
			stats: EMPTY_STATS,
			aging: EMPTY_AGING,
			monthLabel,
			error:
				'We encountered an error while fetching data. The server might be temporarily unavailable. Please refresh the page.'
		};
	}
}) satisfies PageServerLoad;
