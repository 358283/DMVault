import { z } from 'zod';

/**
 * Everything the New Invoice workflow needs: picker row shapes, the strict
 * create payload schema (mass-assignment guard), the BIR VAT breakdown
 * (ported verbatim from the legacy system), and pure line-item helpers
 * (add / duplicate / reorder) shared by the editor UI and unit tests.
 */

// ─── Picker rows (load-time lookups) ─────────────────────────────────────────

export const InvoiceClientOptionSchema = z.object({
	client_id: z.uuid(),
	is_individual: z.boolean(),
	first_name: z.string(),
	last_name: z.string(),
	middle_name: z.string().nullable(),
	company_name: z.string().nullable(),
	tin: z.string().nullable(),
	email: z.string().nullable()
});

export type InvoiceClientOption = z.infer<typeof InvoiceClientOptionSchema>;

export const InvoiceApplicationOptionSchema = z.object({
	application_id: z.uuid(),
	application_number: z.string().nullable(),
	title_of_invention: z.string(),
	client_id: z.uuid()
});

export type InvoiceApplicationOption = z.infer<typeof InvoiceApplicationOptionSchema>;

/** Resilient row-by-row parsing - one malformed row never sinks the page. */
export function parsePickerRows<T>(rows: unknown[], schema: z.ZodType<T>, label: string): T[] {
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

// ─── Line items ──────────────────────────────────────────────────────────────

export const LINE_ITEM_TYPES = ['professional_fee', 'disbursement'] as const;
export type LineItemType = (typeof LINE_ITEM_TYPES)[number];

export const LINE_ITEM_TYPE_LABELS: Record<LineItemType, string> = {
	professional_fee: 'Professional Fee (VAT 12%)',
	disbursement: 'Disbursement (VAT-Exempt)'
};

/**
 * One editable line item on the New Invoice form. `id` is client-only -
 * it keys {#each} blocks and drag-and-drop; the server assigns `sort_order`
 * from the array position instead.
 */
export interface LineItemDraft {
	id: string;
	description: string;
	quantity: number;
	unit_cost: number;
	line_type: LineItemType;
	is_vatable: boolean;
}

export function createLineItem(partial: Partial<Omit<LineItemDraft, 'id'>> = {}): LineItemDraft {
	return {
		id: crypto.randomUUID(),
		description: partial.description ?? '',
		quantity: partial.quantity ?? 1,
		unit_cost: partial.unit_cost ?? 0,
		line_type: partial.line_type ?? 'professional_fee',
		is_vatable:
			partial.is_vatable ?? (partial.line_type ?? 'professional_fee') === 'professional_fee'
	};
}

/** Inserts a copy of the item at `index` right after it, with a fresh id. */
export function duplicateLineItem(items: LineItemDraft[], index: number): LineItemDraft[] {
	const source = items[index];
	if (!source) return items;
	const copy = createLineItem({
		description: source.description,
		quantity: source.quantity,
		unit_cost: source.unit_cost,
		line_type: source.line_type,
		is_vatable: source.is_vatable
	});
	return [...items.slice(0, index + 1), copy, ...items.slice(index + 1)];
}

/** Moves the item at `fromIndex` to `toIndex` (clamped). Pure. */
export function moveLineItem(
	items: LineItemDraft[],
	fromIndex: number,
	toIndex: number
): LineItemDraft[] {
	if (fromIndex < 0 || fromIndex >= items.length) return items;
	const clamped = Math.max(0, Math.min(items.length - 1, toIndex));
	if (clamped === fromIndex) return items;
	const next = [...items];
	const [moved] = next.splice(fromIndex, 1);
	next.splice(clamped, 0, moved);
	return next;
}

// ─── Create payload schema (server-side, strict) ─────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const LineItemSchema = z.object({
	description: z.string().trim().min(1, 'Every line item needs a description.').max(500),
	quantity: z
		.number()
		.int('Quantity must be a whole number.')
		.min(1, 'Quantity must be at least 1.')
		.max(9999),
	unit_cost: z.number().min(0, 'Unit cost cannot be negative.').max(99_999_999.99),
	line_type: z.enum(LINE_ITEM_TYPES),
	is_vatable: z.boolean()
});

export const CreateInvoiceSchema = z.object({
	client_id: z.uuid('Please select a client.'),
	application_id: z.uuid('Please select an application.'),
	// The real invoice number issued to the client (BIR booklet / payment
	// portal). Required: staff enter the official number here directly.
	invoice_number: z
		.string()
		.trim()
		.min(1, 'Invoice number is required.')
		.max(100, 'Invoice number is too long.'),
	issue_date: z.string().regex(DATE_RE, 'Issue date is required.'),
	due_date: z
		.union([z.literal(''), z.string().regex(DATE_RE)])
		.nullable()
		.default(null)
		.transform((v) => (v === '' || v === null ? null : v)),
	notes: z.string().trim().max(2000).default(''),
	line_items: z
		.array(LineItemSchema)
		.min(1, 'Add at least one line item.')
		.max(100, 'An invoice cannot have more than 100 line items.')
});

export type CreateInvoicePayload = z.infer<typeof CreateInvoiceSchema>;

/** Inline TIN update from the New Invoice page (client profile write). */
export const UpdateClientTinSchema = z.object({
	client_id: z.uuid(),
	tin: z.string().trim().min(1, 'TIN is required.').max(32, 'TIN is too long.')
});

export type UpdateClientTinPayload = z.infer<typeof UpdateClientTinSchema>;

// ─── VAT breakdown (ported from legacy - VAT-inclusive pricing) ──────────────

export interface VatBreakdown {
	/** Sum of vatable line item totals ÷ 1.12 (net of VAT). */
	vatableSales: number;
	/** 12% VAT on vatable sales. */
	vatAmount: number;
	/** Sum of non-vatable (VAT-exempt) line items. */
	vatExemptSales: number;
	/** Zero-rated sales (always 0 - kept for BIR form parity). */
	zeroRatedSales: number;
	/** Grand total of all line items. */
	totalAmount: number;
}

/**
 * Computes the BIR-compliant VAT breakdown from line items.
 * Professional fees are VAT-INCLUSIVE: vatableSales = total ÷ 1.12,
 * vatAmount = vatableSales × 0.12. Disbursements (IPOPHL fees) are VAT-exempt.
 */
export function computeVatBreakdown(
	lineItems: Array<{ quantity: number; unit_cost: number; is_vatable: boolean }>
): VatBreakdown {
	let vatableTotal = 0;
	let exemptTotal = 0;

	for (const item of lineItems) {
		// `|| 0` guards against cleared number inputs (undefined/NaN) so the
		// live preview never shows NaN while the user edits.
		const lineTotal = (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0);
		if (item.is_vatable) vatableTotal += lineTotal;
		else exemptTotal += lineTotal;
	}

	const vatableSales = Math.round((vatableTotal / 1.12) * 100) / 100;
	const vatAmount = Math.round(vatableSales * 0.12 * 100) / 100;

	return {
		vatableSales,
		vatAmount,
		vatExemptSales: exemptTotal,
		zeroRatedSales: 0,
		totalAmount: vatableTotal + exemptTotal
	};
}
