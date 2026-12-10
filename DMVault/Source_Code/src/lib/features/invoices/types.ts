import { z } from 'zod';
import { getClientDisplayName } from '$lib/features/clients/types';

/** Mirrors `private.invoice_status` (order = receivable lifecycle). */
export const INVOICE_STATUS = [
	'Draft',
	'Issued',
	'Partially Paid',
	'Overdue',
	'Paid',
	'Cancelled',
	'Void'
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUS)[number];

/** Client category toggle (Individual ↔ Corporate entity via `is_individual`). */
export const CLIENT_CATEGORIES = ['all', 'individual', 'corporate'] as const;
export type ClientCategory = (typeof CLIENT_CATEGORIES)[number];

/** AR aging buckets (computed from `due_date`, never the stored status flag). */
export const AGING_BUCKETS = ['current', '1-30', '31-60', '60-plus'] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

export const AGING_BUCKET_LABELS: Record<AgingBucket, string> = {
	current: 'Current',
	'1-30': '1-30 Days',
	'31-60': '31-60 Days',
	'60-plus': '60+ Days'
};

/** Columns the invoices table can sort by (whitelist - never trust the URL). */
export const SORTABLE_COLUMNS = [
	'balance',
	'due_date',
	'issue_date',
	'client',
	'total_amount',
	'invoice_number',
	'status'
] as const;

export type InvoiceSortColumn = (typeof SORTABLE_COLUMNS)[number];

export type SortDirection = 'asc' | 'desc';

/** One entry in the multi-column sort stack; array order = sort priority. */
export interface InvoiceSort {
	column: InvoiceSortColumn;
	dir: SortDirection;
}

/** Applied when no `sort` param is present (or all values are invalid). */
export const DEFAULT_SORTS: InvoiceSort[] = [{ column: 'issue_date', dir: 'desc' }];

/** Display labels for sortable columns (table headers + Sort menu). */
export const SORTABLE_COLUMN_LABELS: Record<InvoiceSortColumn, string> = {
	balance: 'Balance',
	due_date: 'Due Date',
	issue_date: 'Issue Date',
	client: 'Client',
	total_amount: 'Total',
	invoice_number: 'Invoice #',
	status: 'Status'
};

/**
 * Serializes the sort stack to the `column:dir,column:dir` URL format.
 * Returns null for the empty/default stack so the param stays out of the URL.
 */
export function serializeSorts(sorts: InvoiceSort[]): string | null {
	if (sorts.length === 0) return null;
	const serialized = sorts.map((s) => `${s.column}:${s.dir}`).join(',');
	const fallback = DEFAULT_SORTS.map((s) => `${s.column}:${s.dir}`).join(',');
	return serialized === fallback ? null : serialized;
}

/**
 * Client relation embedded in invoice queries. The billing fields (tin,
 * registered_address, business_style) are only selected by the detail page -
 * optional so the list page's leaner embed still parses.
 */
const EmbeddedClientSchema = z
	.object({
		first_name: z.string(),
		last_name: z.string(),
		middle_name: z.string().nullable(),
		company_name: z.string().nullable(),
		is_individual: z.boolean(),
		email: z.string().nullable(),
		tin: z.string().nullable().optional(),
		registered_address: z.string().nullable().optional(),
		business_style: z.string().nullable().optional()
	})
	.nullable()
	.optional();

const EmbeddedApplicationSchema = z
	.object({
		title_of_invention: z.string(),
		application_number: z.string().nullable()
	})
	.nullable()
	.optional();

/** Row shape of `api.invoices` with embedded client + application relations. */
export const InvoiceSchema = z.object({
	invoice_id: z.uuid(),
	invoice_number: z.string().nullable(),
	client_id: z.uuid(),
	application_id: z.uuid(),
	issue_date: z.string(),
	due_date: z.string().nullable(),
	status: z.enum(INVOICE_STATUS),
	notes: z.string().nullable(),
	vatable_sales: z.coerce.number(),
	vat_amount: z.coerce.number(),
	vat_exempt_sales: z.coerce.number(),
	zero_rated_sales: z.coerce.number(),
	total_amount: z.coerce.number(),
	amount_paid: z.coerce.number(),
	ewt_amount: z.coerce.number(),
	created_by: z.uuid().nullable(),
	created_by_name: z.string().nullable(),
	created_at: z.string(),
	updated_at: z.string(),
	// Embedded relations (present when fetched with joins)
	client_profiles: EmbeddedClientSchema,
	ip_applications: EmbeddedApplicationSchema
});

export type Invoice = z.infer<typeof InvoiceSchema>;

// ─── Derived financial + aging helpers ───────────────────────────────────────

/**
 * Outstanding receivable balance. Carried over from the legacy page:
 * the EWT (expanded withholding tax) portion is withheld by the client and
 * never collected as cash, so it is netted out of the amount due.
 */
export function getInvoiceBalance(
	invoice: Pick<Invoice, 'total_amount' | 'amount_paid' | 'ewt_amount'>
): number {
	return invoice.total_amount - invoice.amount_paid - invoice.ewt_amount;
}

/**
 * Statuses that are not an open, billable receivable: Draft (not yet sent, so
 * not yet owed) plus the settled/voided ones. Keeping Draft out is what lets
 * the four aging buckets sum exactly to the "Total Outstanding" headline metric.
 */
const NON_RECEIVABLE_STATUSES: readonly InvoiceStatus[] = ['Draft', 'Paid', 'Cancelled', 'Void'];

/** True when the invoice is issued-and-unpaid - an outstanding, collectible balance. */
export function isReceivable(invoice: Invoice): boolean {
	return getInvoiceBalance(invoice) > 0 && !NON_RECEIVABLE_STATUSES.includes(invoice.status);
}

const MS_PER_DAY = 86_400_000;

/** Parses a `date` column (`YYYY-MM-DD`) as a UTC day number (DST-safe). */
function toUtcDay(dateStr: string): number {
	const [year, month, day] = dateStr.split('-').map(Number);
	return Date.UTC(year, month - 1, day);
}

/**
 * Whole days an invoice is past its due date (0 = not yet due / no due date).
 * `today` is injectable for deterministic tests.
 */
export function getDaysOverdue(
	invoice: Pick<Invoice, 'due_date'>,
	today: Date = new Date()
): number {
	if (!invoice.due_date) return 0;
	const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
	return Math.floor((todayUtc - toUtcDay(invoice.due_date)) / MS_PER_DAY);
}

/**
 * Maps an invoice to its AR aging bucket based on `due_date`. The stored
 * `Overdue` status flag is intentionally ignored - it can drift out of sync,
 * whereas the due date is authoritative.
 */
export function getAgingBucket(invoice: Invoice, today: Date = new Date()): AgingBucket {
	const days = getDaysOverdue(invoice, today);
	if (days <= 0) return 'current';
	if (days <= 30) return '1-30';
	if (days <= 60) return '31-60';
	return '60-plus';
}

/**
 * The number shown to users: the invoice number entered by staff (the real
 * BIR/portal number). There is no separate system ID anymore.
 */
export function getInvoiceDisplayNumber(invoice: Pick<Invoice, 'invoice_number'>): string | null {
	return invoice.invoice_number?.trim() ? invoice.invoice_number.trim() : null;
}

/** Payment counterpart of {@link getInvoiceDisplayNumber}. */
export function getReceiptDisplayNumber(
	payment: Pick<InvoicePayment, 'receipt_number'>
): string | null {
	return payment.receipt_number?.trim() ? payment.receipt_number.trim() : null;
}

/** Display name of the invoice's client (Individual → person, Corporate → company). */
export function getInvoiceClientName(invoice: Invoice): string {
	const client = invoice.client_profiles;
	if (!client) return 'N/A';
	return getClientDisplayName({
		is_individual: client.is_individual,
		first_name: client.first_name,
		middle_name: client.middle_name,
		last_name: client.last_name,
		company_name: client.company_name
	});
}

// ─── Aggregate shapes ─────────────────────────────────────────────────────────

export interface InvoiceStats {
	totalOutstanding: number;
	revenueThisMonth: number;
	invoicesSentThisMonth: number;
	overdueCount: number;
}

export interface AgingBucketStat {
	count: number;
	amount: number;
}

export type AgingBreakdown = Record<AgingBucket, AgingBucketStat>;

// ─── Detail page shapes ───────────────────────────────────────────────────────

/** Row of `api.invoice_line_items` (ordered by sort_order on the detail page). */
export const InvoiceLineItemSchema = z.object({
	line_item_id: z.uuid(),
	invoice_id: z.uuid(),
	description: z.string(),
	quantity: z.number().int(),
	unit_cost: z.coerce.number(),
	total_amount: z.coerce.number(),
	line_type: z.string(),
	is_vatable: z.boolean(),
	sort_order: z.number().int(),
	created_at: z.string()
});

export type InvoiceLineItem = z.infer<typeof InvoiceLineItemSchema>;

/** `user_profiles` embed on a payment row - drives the "Recorded by" line. */
const EmbeddedRecorderSchema = z
	.object({
		first_name: z.string().nullable(),
		last_name: z.string().nullable()
	})
	.nullable()
	.optional();

/** Row of `api.invoice_payments` with the recorder's profile embedded. */
export const InvoicePaymentSchema = z.object({
	payment_id: z.uuid(),
	invoice_id: z.uuid(),
	receipt_number: z.string().nullable(),
	amount: z.coerce.number(),
	payment_date: z.string(),
	payment_method: z.string(),
	ewt_amount: z.coerce.number(),
	ewt_rate: z.coerce.number().nullable(),
	notes: z.string().nullable(),
	proof_image_path: z.string().nullable(),
	recorded_by: z.uuid().nullable(),
	recorded_by_name: z.string().nullable(),
	created_at: z.string(),
	user_profiles: EmbeddedRecorderSchema
});

export type InvoicePayment = z.infer<typeof InvoicePaymentSchema>;

/** Singleton row of `api.company_settings` (BIR invoice header/footer).
 *  Canonical definition lives in the settings feature - re-exported here so
 *  existing invoice imports keep working. */
export { CompanySettingsSchema, type CompanySettings } from '$lib/features/settings/types';

/** Audit event types that constitute an invoice's lifecycle trail. */
export const INVOICE_AUDIT_EVENT_TYPES = [
	'Created Invoice',
	'Edited Invoice',
	'Cancelled Invoice',
	'Recorded Payment'
] as const;

/** Row of `api.audit_logs` as consumed by the Invoice Activity Log widget. */
export const InvoiceActivityEntrySchema = z.object({
	log_id: z.uuid(),
	event_type: z.string(),
	details: z.string(),
	severity_level: z.enum(['warning', 'danger', 'neutral', 'notice']),
	ip_address: z.string().nullable(),
	timestamp: z.string()
});

export type InvoiceActivityEntry = z.infer<typeof InvoiceActivityEntrySchema>;

/**
 * Days overdue surfaced by the detail page's Aging Alert Indicator, or 0 when
 * no alert should render. Deliberately computed from `due_date` (never the
 * stored `Overdue` flag, which can drift) and gated on an open receivable -
 * covers Overdue / Partially Paid plus an Issued invoice that slipped past
 * its due date without a status flip.
 */
export function getAgingAlertDays(
	invoice: Pick<Invoice, 'due_date' | 'total_amount' | 'amount_paid' | 'ewt_amount' | 'status'>,
	today: Date = new Date()
): number {
	if (!isReceivable(invoice as Invoice)) return 0;
	return Math.max(0, getDaysOverdue(invoice, today));
}
