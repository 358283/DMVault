import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
	AGING_BUCKETS,
	CLIENT_CATEGORIES,
	DEFAULT_SORTS,
	INVOICE_AUDIT_EVENT_TYPES,
	INVOICE_STATUS,
	InvoiceActivityEntrySchema,
	InvoiceLineItemSchema,
	InvoicePaymentSchema,
	InvoiceSchema,
	CompanySettingsSchema,
	SORTABLE_COLUMNS,
	getAgingBucket,
	getInvoiceBalance,
	getInvoiceClientName,
	getInvoiceDisplayNumber,
	isReceivable,
	type AgingBreakdown,
	type AgingBucket,
	type ClientCategory,
	type CompanySettings,
	type Invoice,
	type InvoiceActivityEntry,
	type InvoiceLineItem,
	type InvoicePayment,
	type InvoiceSort,
	type InvoiceStats,
	type InvoiceStatus
} from '$lib/features/invoices/types';

export const PAGE_SIZE = 10;

export interface InvoiceQueryParams {
	page: number;
	search: string;
	status: InvoiceStatus | 'all';
	category: ClientCategory;
	/** YYYY-MM-DD bounds; null = unbounded on that side. */
	issueFrom: string | null;
	issueTo: string | null;
	dueFrom: string | null;
	dueTo: string | null;
	aging: AgingBucket | 'all';
	/** Multi-column sort stack; array order = sort priority. */
	sorts: InvoiceSort[];
}

export interface InvoicePage {
	invoices: Invoice[];
	/** Effective page after clamping to the available range. */
	page: number;
	totalCount: number;
	pageCount: number;
}

const DEFAULT_PARAMS: InvoiceQueryParams = {
	page: 1,
	search: '',
	status: 'all',
	category: 'all',
	issueFrom: null,
	issueTo: null,
	dueFrom: null,
	dueTo: null,
	aging: 'all',
	sorts: DEFAULT_SORTS
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Accepts only strict `YYYY-MM-DD` values; anything else is dropped. */
function parseDateParam(raw: string | null): string | null {
	if (!raw) return null;
	const value = raw.trim();
	return DATE_RE.test(value) ? value : null;
}

/**
 * Parses the `sort` param (`column:dir,column:dir`, priority-ordered).
 * Invalid entries are dropped and duplicate columns keep their first
 * occurrence; falls back to the default stack when nothing valid remains.
 */
function parseSorts(raw: string): InvoiceSort[] {
	const sorts: InvoiceSort[] = [];
	for (const part of raw.split(',')) {
		const [column, dir] = part.split(':');
		if (
			!(SORTABLE_COLUMNS as readonly string[]).includes(column) ||
			(dir !== 'asc' && dir !== 'desc') ||
			sorts.some((s) => s.column === column)
		) {
			continue;
		}
		sorts.push({ column: column as InvoiceSort['column'], dir });
	}
	return sorts.length > 0 ? sorts : DEFAULT_PARAMS.sorts;
}

/** Parses & validates the invoices list URL search params. Pure. */
export function parseInvoiceQuery(searchParams: URLSearchParams): InvoiceQueryParams {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : DEFAULT_PARAMS.page;

	const search = (searchParams.get('search') ?? '').slice(0, 100).trim();

	const rawStatus = searchParams.get('status') ?? '';
	const status = (INVOICE_STATUS as readonly string[]).includes(rawStatus)
		? (rawStatus as InvoiceStatus)
		: DEFAULT_PARAMS.status;

	const rawCategory = searchParams.get('category') ?? '';
	const category = (CLIENT_CATEGORIES as readonly string[]).includes(rawCategory)
		? (rawCategory as ClientCategory)
		: DEFAULT_PARAMS.category;

	const rawAging = searchParams.get('aging') ?? '';
	const aging = (AGING_BUCKETS as readonly string[]).includes(rawAging)
		? (rawAging as AgingBucket)
		: DEFAULT_PARAMS.aging;

	return {
		page,
		search,
		status,
		category,
		issueFrom: parseDateParam(searchParams.get('issueFrom')),
		issueTo: parseDateParam(searchParams.get('issueTo')),
		dueFrom: parseDateParam(searchParams.get('dueFrom')),
		dueTo: parseDateParam(searchParams.get('dueTo')),
		aging,
		sorts: parseSorts(searchParams.get('sort') ?? '')
	};
}

/**
 * Parses raw DB rows one-by-one. Malformed rows are logged and skipped instead
 * of failing the whole page (resilient parsing rule).
 */
export function parseInvoiceRows(rows: unknown[]): Invoice[] {
	const invoices: Invoice[] = [];
	for (const row of rows) {
		const parsed = InvoiceSchema.safeParse(row);
		if (parsed.success) {
			invoices.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed invoices row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return invoices;
}

/** Status sort order: follows the receivable lifecycle, not the alphabet. */
const STATUS_RANK: Record<InvoiceStatus, number> = {
	Draft: 0,
	Issued: 1,
	'Partially Paid': 2,
	Overdue: 3,
	Paid: 4,
	Cancelled: 5,
	Void: 6
};

/** Comparable value for a sortable column; null = "sorts last" (e.g. no due date). */
function sortValue(invoice: Invoice, column: InvoiceSort['column']): string | number | null {
	switch (column) {
		case 'balance':
			return getInvoiceBalance(invoice);
		case 'total_amount':
			return invoice.total_amount;
		case 'client':
			return getInvoiceClientName(invoice).toLowerCase();
		case 'status':
			return STATUS_RANK[invoice.status];
		case 'invoice_number':
			// Sorts by the invoice number (the user-entered official number).
			return getInvoiceDisplayNumber(invoice)?.toLowerCase() ?? null;
		case 'issue_date':
			return invoice.issue_date;
		case 'due_date':
			return invoice.due_date;
	}
}

function compareInvoices(a: Invoice, b: Invoice, sorts: InvoiceSort[]): number {
	for (const { column, dir } of sorts) {
		const av = sortValue(a, column);
		const bv = sortValue(b, column);
		let result: number;
		// Null placement is direction-independent: blanks always sink to the end.
		if (av === null && bv === null) result = 0;
		else if (av === null) result = 1;
		else if (bv === null) result = -1;
		else {
			result =
				typeof av === 'number' && typeof bv === 'number'
					? av - bv
					: String(av).localeCompare(String(bv));
			if (dir === 'desc') result = -result;
		}
		if (result !== 0) return result;
	}
	return 0;
}

/**
 * Applies search/status/category/date-range/aging filters, multi-column
 * sorting, and pagination in memory. The invoice ledger is small (a single
 * consultancy's receivables), so a single fetch filtered in JS keeps Balance
 * (a computed value) and Client (an embedded relation) sortable without
 * maintaining a parameterized SQL variant or a computed column.
 */
export function applyInvoiceQuery(
	invoices: Invoice[],
	params: InvoiceQueryParams,
	today: Date = new Date()
): InvoicePage {
	const term = params.search.toLowerCase();

	const filtered = invoices.filter((invoice) => {
		if (params.status !== 'all' && invoice.status !== params.status) return false;

		if (params.category === 'individual' && invoice.client_profiles?.is_individual !== true)
			return false;
		if (params.category === 'corporate' && invoice.client_profiles?.is_individual !== false)
			return false;

		// `date` columns are YYYY-MM-DD, so lexical comparison is chronological.
		if (params.issueFrom && invoice.issue_date < params.issueFrom) return false;
		if (params.issueTo && invoice.issue_date > params.issueTo) return false;
		if (params.dueFrom && (invoice.due_date === null || invoice.due_date < params.dueFrom))
			return false;
		if (params.dueTo && (invoice.due_date === null || invoice.due_date > params.dueTo))
			return false;

		if (params.aging !== 'all') {
			if (!isReceivable(invoice)) return false;
			if (getAgingBucket(invoice, today) !== params.aging) return false;
		}

		if (term) {
			// The invoice number is the only identifier, searchable directly.
			const haystack =
				`${invoice.invoice_number ?? ''} ${getInvoiceClientName(invoice)} ${invoice.ip_applications?.title_of_invention ?? ''}`.toLowerCase();
			if (!haystack.includes(term)) return false;
		}
		return true;
	});

	const sorted = [...filtered].sort((a, b) => compareInvoices(a, b, params.sorts));

	const totalCount = sorted.length;
	const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
	const page = Math.min(params.page, pageCount);
	const from = (page - 1) * PAGE_SIZE;

	return { invoices: sorted.slice(from, from + PAGE_SIZE), page, totalCount, pageCount };
}

/** Fetches the full invoice ledger with embedded client + application. */
export async function fetchInvoices(supabase: SupabaseClient): Promise<Invoice[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('invoices')
		.select(
			`*,
			client_profiles!left (first_name, last_name, middle_name, company_name, is_individual, email),
			ip_applications!left (title_of_invention, application_number)`
		);

	if (error) {
		console.error('Failed to fetch invoices:', error);
		throw new Error('invoices.fetch_failed', { cause: error });
	}

	return parseInvoiceRows(data ?? []);
}

/** Sums cash collections (payments) within the given inclusive month window. */
export async function fetchMonthlyRevenue(
	supabase: SupabaseClient,
	monthStart: string,
	monthEnd: string
): Promise<number> {
	const { data, error } = await supabase
		.schema('api')
		.from('invoice_payments')
		.select('amount')
		.gte('payment_date', monthStart)
		.lte('payment_date', monthEnd);

	if (error) {
		console.error('Failed to fetch monthly revenue:', error);
		return 0;
	}

	return (data ?? []).reduce(
		(sum, row) => sum + (Number((row as { amount: unknown }).amount) || 0),
		0
	);
}

/** Inclusive `YYYY-MM-DD` bounds of the calendar month containing `today`. */
export function currentMonthBounds(today: Date = new Date()): { start: string; end: string } {
	const year = today.getFullYear();
	const month = today.getMonth();
	const start = new Date(Date.UTC(year, month, 1)).toISOString().split('T')[0];
	const end = new Date(Date.UTC(year, month + 1, 0)).toISOString().split('T')[0];
	return { start, end };
}

/**
 * Computes the four headline metrics across the WHOLE ledger (unfiltered), so
 * the summary cards always reflect global AR health regardless of table filters.
 */
export function computeInvoiceStats(
	invoices: Invoice[],
	revenueThisMonth: number,
	monthStart: string,
	monthEnd: string,
	today: Date = new Date()
): InvoiceStats {
	let totalOutstanding = 0;
	let invoicesSentThisMonth = 0;
	let overdueCount = 0;

	for (const invoice of invoices) {
		if (isReceivable(invoice)) {
			totalOutstanding += getInvoiceBalance(invoice);
			if (
				getAgingBucket(invoice, today) === '1-30' ||
				getAgingBucket(invoice, today) === '31-60' ||
				getAgingBucket(invoice, today) === '60-plus'
			) {
				overdueCount++;
			}
		}
		// "Sent" = left the draft stage and was not voided/cancelled.
		if (
			invoice.status !== 'Draft' &&
			invoice.status !== 'Cancelled' &&
			invoice.status !== 'Void' &&
			invoice.issue_date >= monthStart &&
			invoice.issue_date <= monthEnd
		) {
			invoicesSentThisMonth++;
		}
	}

	return { totalOutstanding, revenueThisMonth, invoicesSentThisMonth, overdueCount };
}

/**
 * Buckets every open receivable by days-past-due for the AR aging card.
 * Counts and amounts are derived from the same `getAgingBucket` helper used by
 * the table's aging filter, so the two always agree.
 */
export function computeAgingBreakdown(
	invoices: Invoice[],
	today: Date = new Date()
): AgingBreakdown {
	const breakdown: AgingBreakdown = {
		current: { count: 0, amount: 0 },
		'1-30': { count: 0, amount: 0 },
		'31-60': { count: 0, amount: 0 },
		'60-plus': { count: 0, amount: 0 }
	};

	for (const invoice of invoices) {
		if (!isReceivable(invoice)) continue;
		const bucket = getAgingBucket(invoice, today);
		breakdown[bucket].count++;
		breakdown[bucket].amount += getInvoiceBalance(invoice);
	}

	return breakdown;
}

// ─── Detail page queries ──────────────────────────────────────────────────────

/** Everything the invoice detail page renders, in one parallel fetch. */
export interface InvoiceDetail {
	invoice: Invoice;
	lineItems: InvoiceLineItem[];
	payments: InvoicePayment[];
	companySettings: CompanySettings | null;
}

/** Resilient row-by-row parsing — one malformed row never sinks the page. */
function parseRows<T>(rows: unknown[], schema: z.ZodType<T>, label: string): T[] {
	const parsed: T[] = [];
	for (const row of rows) {
		const result = schema.safeParse(row);
		if (result.success) parsed.push(result.data);
		else
			console.warn(
				`Skipping malformed ${label} row:`,
				JSON.stringify(result.error.issues[0] ?? {})
			);
	}
	return parsed;
}

/**
 * Fetches one invoice with its line items, payment history, and the company
 * settings singleton. Returns null when the row is missing OR invisible to
 * the caller's RLS scope — the route maps both to a 404 (no existence leak).
 */
export async function fetchInvoiceDetail(
	supabase: SupabaseClient,
	invoiceId: string
): Promise<InvoiceDetail | null> {
	const [invoiceResult, lineItemsResult, paymentsResult, companyResult] = await Promise.all([
		supabase
			.schema('api')
			.from('invoices')
			.select(
				`*,
				client_profiles!left (first_name, last_name, middle_name, company_name, is_individual, email, tin, registered_address, business_style),
				ip_applications!left (title_of_invention, application_number)`
			)
			.eq('invoice_id', invoiceId)
			.maybeSingle(),
		supabase
			.schema('api')
			.from('invoice_line_items')
			.select('*')
			.eq('invoice_id', invoiceId)
			.order('sort_order', { ascending: true }),
		supabase
			.schema('api')
			.from('invoice_payments')
			.select('*, user_profiles!left (first_name, last_name)')
			.eq('invoice_id', invoiceId)
			.order('created_at', { ascending: false }),
		supabase.schema('api').from('company_settings').select('*').eq('id', 1).maybeSingle()
	]);

	if (invoiceResult.error) {
		console.error('Failed to fetch invoice detail:', invoiceResult.error);
		throw new Error('invoices.detail_fetch_failed', { cause: invoiceResult.error });
	}
	if (!invoiceResult.data) return null;

	const invoiceParsed = InvoiceSchema.safeParse(invoiceResult.data);
	if (!invoiceParsed.success) {
		console.error('Invoice detail parse error:', invoiceParsed.error.flatten());
		throw new Error('invoices.detail_invalid');
	}

	if (lineItemsResult.error) {
		console.error('Failed to fetch invoice line items:', lineItemsResult.error);
	}
	if (paymentsResult.error) {
		console.error('Failed to fetch invoice payments:', paymentsResult.error);
	}

	const companyParsed = CompanySettingsSchema.safeParse(companyResult.data);
	if (!companyParsed.success && companyResult.data) {
		console.warn('Company settings parse failed:', companyParsed.error.issues[0]);
	}

	return {
		invoice: invoiceParsed.data,
		lineItems: parseRows(lineItemsResult.data ?? [], InvoiceLineItemSchema, 'line item'),
		payments: parseRows(paymentsResult.data ?? [], InvoicePaymentSchema, 'payment'),
		companySettings: companyParsed.success ? companyParsed.data : null
	};
}

/**
 * The invoice's lifecycle trail from the append-only audit log, newest first.
 * Matches entries whose details reference the invoice number (the convention
 * every invoice audit write follows: "… Created Invoice INV-2026-000001").
 * The caller must check `audit_logs.view` first — RLS would otherwise
 * silently return zero rows and render a misleading empty feed.
 */
export async function fetchInvoiceActivity(
	supabase: SupabaseClient,
	invoiceNumber: string,
	limit = 100
): Promise<InvoiceActivityEntry[]> {
	// Escape ILIKE metacharacters so the invoice number matches literally.
	const escaped = invoiceNumber.replace(/[%_\\]/g, (ch) => `\\${ch}`);

	const { data, error } = await supabase
		.schema('api')
		.from('audit_logs')
		.select('log_id, event_type, details, severity_level, ip_address, "timestamp"')
		.in('event_type', [...INVOICE_AUDIT_EVENT_TYPES])
		.ilike('details', `%${escaped}%`)
		.order('timestamp', { ascending: false })
		.limit(limit);

	if (error) {
		console.error('Failed to fetch invoice activity:', error);
		return [];
	}

	return parseRows(data ?? [], InvoiceActivityEntrySchema, 'audit log');
}
