import { describe, expect, it } from 'vitest';
import {
	computeVatBreakdown,
	CreateInvoiceSchema,
	createLineItem,
	duplicateLineItem,
	InvoiceApplicationOptionSchema,
	InvoiceClientOptionSchema,
	moveLineItem,
	parsePickerRows,
	type LineItemDraft
} from './create';
import {
	buildInvoiceDraft,
	InvoiceDraftSchema,
	isInvoiceDraftMeaningful,
	INVOICE_DRAFT_VERSION
} from './drafts';

// ─── computeVatBreakdown ─────────────────────────────────────────────────────

describe('computeVatBreakdown', () => {
	it('returns zeros for an empty item list', () => {
		expect(computeVatBreakdown([])).toEqual({
			vatableSales: 0,
			vatAmount: 0,
			vatExemptSales: 0,
			zeroRatedSales: 0,
			totalAmount: 0
		});
	});

	it('extracts net sales and 12% VAT from VAT-inclusive professional fees', () => {
		const breakdown = computeVatBreakdown([{ quantity: 1, unit_cost: 11200, is_vatable: true }]);
		expect(breakdown.vatableSales).toBe(10000);
		expect(breakdown.vatAmount).toBe(1200);
		expect(breakdown.totalAmount).toBe(11200);
		expect(breakdown.vatExemptSales).toBe(0);
	});

	it('multiplies quantity by unit cost before extracting VAT', () => {
		const breakdown = computeVatBreakdown([{ quantity: 3, unit_cost: 1120, is_vatable: true }]);
		expect(breakdown.vatableSales).toBe(3000);
		expect(breakdown.vatAmount).toBe(360);
		expect(breakdown.totalAmount).toBe(3360);
	});

	it('treats non-vatable items as VAT-exempt with no VAT contribution', () => {
		const breakdown = computeVatBreakdown([{ quantity: 1, unit_cost: 5500, is_vatable: false }]);
		expect(breakdown.vatExemptSales).toBe(5500);
		expect(breakdown.vatableSales).toBe(0);
		expect(breakdown.vatAmount).toBe(0);
		expect(breakdown.totalAmount).toBe(5500);
	});

	it('sums mixed vatable and exempt items independently', () => {
		const breakdown = computeVatBreakdown([
			{ quantity: 1, unit_cost: 11200, is_vatable: true },
			{ quantity: 2, unit_cost: 1000, is_vatable: false }
		]);
		expect(breakdown.vatableSales).toBe(10000);
		expect(breakdown.vatAmount).toBe(1200);
		expect(breakdown.vatExemptSales).toBe(2000);
		expect(breakdown.totalAmount).toBe(13200);
	});

	it('rounds VAT to centavos', () => {
		const breakdown = computeVatBreakdown([{ quantity: 1, unit_cost: 100, is_vatable: true }]);
		expect(breakdown.vatableSales).toBe(89.29);
		expect(breakdown.vatAmount).toBe(10.71);
	});
});

// ─── Line item helpers ───────────────────────────────────────────────────────

describe('createLineItem', () => {
	it('applies professional-fee defaults', () => {
		const item = createLineItem();
		expect(item.description).toBe('');
		expect(item.quantity).toBe(1);
		expect(item.unit_cost).toBe(0);
		expect(item.line_type).toBe('professional_fee');
		expect(item.is_vatable).toBe(true);
		expect(item.id).toBeTruthy();
	});

	it('marks disbursements as non-vatable by default', () => {
		const item = createLineItem({ line_type: 'disbursement' });
		expect(item.is_vatable).toBe(false);
	});

	it('generates unique ids', () => {
		expect(createLineItem().id).not.toBe(createLineItem().id);
	});
});

describe('duplicateLineItem', () => {
	const items: LineItemDraft[] = [
		{
			id: 'a',
			description: 'Fee',
			quantity: 2,
			unit_cost: 500,
			line_type: 'professional_fee',
			is_vatable: true
		},
		{
			id: 'b',
			description: 'Filing',
			quantity: 1,
			unit_cost: 3000,
			line_type: 'disbursement',
			is_vatable: false
		}
	];

	it('inserts a copy right after the source with a fresh id', () => {
		const next = duplicateLineItem(items, 0);
		expect(next).toHaveLength(3);
		expect(next[1].description).toBe('Fee');
		expect(next[1].quantity).toBe(2);
		expect(next[1].id).not.toBe('a');
		expect(next[2].id).toBe('b');
	});

	it('returns the same array for an out-of-range index', () => {
		expect(duplicateLineItem(items, 5)).toBe(items);
	});
});

describe('moveLineItem', () => {
	const items: LineItemDraft[] = ['a', 'b', 'c', 'd'].map((id) =>
		createLineItem({ description: id })
	);

	it('moves an item forward', () => {
		const next = moveLineItem(items, 0, 2);
		expect(next.map((i) => i.description)).toEqual(['b', 'c', 'a', 'd']);
	});

	it('moves an item backward', () => {
		const next = moveLineItem(items, 3, 1);
		expect(next.map((i) => i.description)).toEqual(['a', 'd', 'b', 'c']);
	});

	it('clamps out-of-range targets', () => {
		expect(moveLineItem(items, 0, 99).map((i) => i.description)).toEqual(['b', 'c', 'd', 'a']);
		expect(moveLineItem(items, 3, -5).map((i) => i.description)).toEqual(['d', 'a', 'b', 'c']);
	});

	it('is a no-op for same index or invalid source', () => {
		expect(moveLineItem(items, 1, 1)).toBe(items);
		expect(moveLineItem(items, 9, 0)).toBe(items);
	});
});

// ─── CreateInvoiceSchema ─────────────────────────────────────────────────────

const VALID_UUID_1 = 'b47ac10b-58cc-4372-a567-0e02b2c3d479';
const VALID_UUID_2 = 'c47ac10b-58cc-4372-a567-0e02b2c3d479';

function validPayload() {
	return {
		client_id: VALID_UUID_1,
		application_id: VALID_UUID_2,
		invoice_number: 'SI-0001234',
		issue_date: '2026-08-03',
		due_date: '2026-08-17',
		notes: 'Net 14',
		line_items: [
			{
				description: 'Professional Fee: Patent Drafting',
				quantity: 1,
				unit_cost: 11200,
				line_type: 'professional_fee',
				is_vatable: true
			}
		]
	};
}

describe('CreateInvoiceSchema', () => {
	it('accepts a valid payload', () => {
		const result = CreateInvoiceSchema.safeParse(validPayload());
		expect(result.success).toBe(true);
	});

	it('normalizes an empty due_date to null', () => {
		const result = CreateInvoiceSchema.parse({ ...validPayload(), due_date: '' });
		expect(result.due_date).toBeNull();
	});

	it('trims the invoice number', () => {
		const result = CreateInvoiceSchema.parse({
			...validPayload(),
			invoice_number: '  SI-0001234  '
		});
		expect(result.invoice_number).toBe('SI-0001234');
	});

	it('rejects a blank invoice number', () => {
		expect(CreateInvoiceSchema.safeParse({ ...validPayload(), invoice_number: '' }).success).toBe(
			false
		);
		expect(
			CreateInvoiceSchema.safeParse({ ...validPayload(), invoice_number: '   ' }).success
		).toBe(false);
	});

	it('rejects an omitted invoice number', () => {
		const rest: Record<string, unknown> = { ...validPayload() };
		delete rest.invoice_number;
		expect(CreateInvoiceSchema.safeParse(rest).success).toBe(false);
	});

	it('rejects an invoice number over 100 characters', () => {
		expect(
			CreateInvoiceSchema.safeParse({
				...validPayload(),
				invoice_number: 'X'.repeat(101)
			}).success
		).toBe(false);
	});

	it('rejects a missing client', () => {
		expect(CreateInvoiceSchema.safeParse({ ...validPayload(), client_id: '' }).success).toBe(false);
	});

	it('rejects a malformed issue date', () => {
		expect(
			CreateInvoiceSchema.safeParse({ ...validPayload(), issue_date: '08/03/2026' }).success
		).toBe(false);
	});

	it('rejects an empty line item list', () => {
		expect(CreateInvoiceSchema.safeParse({ ...validPayload(), line_items: [] }).success).toBe(
			false
		);
	});

	it('rejects blank descriptions and zero quantities', () => {
		const items = [
			{
				description: '  ',
				quantity: 1,
				unit_cost: 100,
				line_type: 'professional_fee',
				is_vatable: true
			},
			{
				description: 'ok',
				quantity: 0,
				unit_cost: 100,
				line_type: 'professional_fee',
				is_vatable: true
			}
		];
		expect(CreateInvoiceSchema.safeParse({ ...validPayload(), line_items: items }).success).toBe(
			false
		);
	});

	it('rejects negative unit costs', () => {
		const items = [
			{ description: 'x', quantity: 1, unit_cost: -5, line_type: 'disbursement', is_vatable: false }
		];
		expect(CreateInvoiceSchema.safeParse({ ...validPayload(), line_items: items }).success).toBe(
			false
		);
	});
});

// ─── parsePickerRows ─────────────────────────────────────────────────────────

describe('parsePickerRows', () => {
	it('keeps valid rows and skips malformed ones', () => {
		const rows = [
			{
				client_id: VALID_UUID_1,
				is_individual: true,
				first_name: 'Juan',
				last_name: 'Dela Cruz',
				middle_name: null,
				company_name: null,
				tin: '123-456-789',
				email: 'juan@example.com'
			},
			{ client_id: 'not-a-uuid' }
		];
		const parsed = parsePickerRows(rows, InvoiceClientOptionSchema, 'client');
		expect(parsed).toHaveLength(1);
		expect(parsed[0].tin).toBe('123-456-789');
	});

	it('parses application option rows', () => {
		const parsed = parsePickerRows(
			[
				{
					application_id: VALID_UUID_2,
					application_number: null,
					title_of_invention: 'Widget',
					client_id: VALID_UUID_1
				}
			],
			InvoiceApplicationOptionSchema,
			'application'
		);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].application_number).toBeNull();
	});
});

// ─── Drafts ──────────────────────────────────────────────────────────────────

describe('buildInvoiceDraft + InvoiceDraftSchema', () => {
	it('builds a schema-valid snapshot', () => {
		const draft = buildInvoiceDraft({
			clientId: VALID_UUID_1,
			applicationId: VALID_UUID_2,
			invoiceNumber: 'SI-0001234',
			issueDate: '2026-08-03',
			dueDate: '',
			notes: 'note',
			lineItems: [createLineItem({ description: 'Fee', unit_cost: 100 })]
		});
		expect(draft.version).toBe(INVOICE_DRAFT_VERSION);
		expect(draft.invoiceNumber).toBe('SI-0001234');
		expect(InvoiceDraftSchema.safeParse(draft).success).toBe(true);
	});

	it('rejects snapshots from a different version', () => {
		const draft = buildInvoiceDraft({
			clientId: '',
			applicationId: '',
			invoiceNumber: '',
			issueDate: '',
			dueDate: '',
			notes: '',
			lineItems: []
		});
		expect(InvoiceDraftSchema.safeParse({ ...draft, version: 99 }).success).toBe(false);
	});

	it('still parses drafts saved before the invoice number field existed', () => {
		const legacy = {
			version: INVOICE_DRAFT_VERSION,
			savedAt: '2026-08-03T00:00:00Z',
			clientId: VALID_UUID_1,
			applicationId: VALID_UUID_2,
			issueDate: '2026-08-03',
			dueDate: '',
			notes: '',
			lineItems: []
		};
		const parsed = InvoiceDraftSchema.safeParse(legacy);
		expect(parsed.success).toBe(true);
		if (parsed.success) expect(parsed.data.invoiceNumber).toBe('');
	});
});

describe('isInvoiceDraftMeaningful', () => {
	const blank = () =>
		buildInvoiceDraft({
			clientId: '',
			applicationId: '',
			invoiceNumber: '',
			issueDate: '2026-08-03',
			dueDate: '',
			notes: '',
			lineItems: [createLineItem()]
		});

	it('is false for null and blank drafts', () => {
		expect(isInvoiceDraftMeaningful(null)).toBe(false);
		expect(isInvoiceDraftMeaningful(blank())).toBe(false);
	});

	it('is true once a client is chosen', () => {
		expect(isInvoiceDraftMeaningful({ ...blank(), clientId: VALID_UUID_1 })).toBe(true);
	});

	it('is true once an invoice number is entered', () => {
		expect(isInvoiceDraftMeaningful({ ...blank(), invoiceNumber: 'SI-1' })).toBe(true);
	});

	it('is true when a line item has content', () => {
		const draft = blank();
		draft.lineItems[0].description = 'Professional Fee';
		expect(isInvoiceDraftMeaningful(draft)).toBe(true);
	});

	it('is true when notes have content', () => {
		expect(isInvoiceDraftMeaningful({ ...blank(), notes: 'Terms' })).toBe(true);
	});
});
