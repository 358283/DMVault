import { describe, expect, it } from 'vitest';
import {
	computeEwtAmount,
	isAllowedProofFileMetadata,
	isProofPathForInvoice,
	RecordPaymentSchema,
	validateProofFileBytes
} from './payments';
import {
	getAgingAlertDays,
	getInvoiceDisplayNumber,
	getReceiptDisplayNumber,
	type Invoice
} from './types';

const INVOICE_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

const VALID_PAYLOAD = {
	invoice_id: INVOICE_ID,
	amount: 11200,
	receipt_number: 'OR-0004321',
	payment_date: '2026-08-03',
	payment_method: 'Bank Transfer',
	ewt_rate: 0.02,
	ewt_amount: 224,
	notes: 'BDO deposit',
	proof_image_path: `${INVOICE_ID}/33333333-3333-4333-8333-333333333333.jpg`
};

// ─── RecordPaymentSchema ─────────────────────────────────────────────────────

describe('RecordPaymentSchema', () => {
	it('accepts a valid payload', () => {
		const result = RecordPaymentSchema.safeParse(VALID_PAYLOAD);
		expect(result.success).toBe(true);
	});

	it('defaults notes and proof path when omitted', () => {
		const rest: Record<string, unknown> = { ...VALID_PAYLOAD };
		delete rest.proof_image_path;
		delete rest.notes;
		const result = RecordPaymentSchema.safeParse(rest);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.notes).toBe('');
			expect(result.data.proof_image_path).toBeNull();
		}
	});

	it('rejects a zero or negative amount', () => {
		expect(RecordPaymentSchema.safeParse({ ...VALID_PAYLOAD, amount: 0 }).success).toBe(false);
		expect(RecordPaymentSchema.safeParse({ ...VALID_PAYLOAD, amount: -5 }).success).toBe(false);
	});

	it('rejects unknown payment methods and EWT rates', () => {
		expect(
			RecordPaymentSchema.safeParse({ ...VALID_PAYLOAD, payment_method: 'Crypto' }).success
		).toBe(false);
		expect(RecordPaymentSchema.safeParse({ ...VALID_PAYLOAD, ewt_rate: 0.05 }).success).toBe(false);
	});

	it('rejects a malformed payment date', () => {
		expect(
			RecordPaymentSchema.safeParse({ ...VALID_PAYLOAD, payment_date: '08/03/2026' }).success
		).toBe(false);
	});

	it('rejects a proof path outside the expected shape', () => {
		expect(
			RecordPaymentSchema.safeParse({ ...VALID_PAYLOAD, proof_image_path: 'receipts/x.jpg' })
				.success
		).toBe(false);
	});

	it('strips unknown keys (mass-assignment guard)', () => {
		const result = RecordPaymentSchema.safeParse({
			...VALID_PAYLOAD,
			recorded_by: OTHER_ID,
			official_receipt_number: 'OR-2026-999999'
		});
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data).not.toHaveProperty('recorded_by');
			expect(result.data).not.toHaveProperty('official_receipt_number');
		}
	});

	it('accepts a receipt number and trims it', () => {
		const result = RecordPaymentSchema.parse({
			...VALID_PAYLOAD,
			receipt_number: '  OR-0004321  '
		});
		expect(result.receipt_number).toBe('OR-0004321');
	});

	it('rejects a blank or omitted receipt number', () => {
		expect(RecordPaymentSchema.safeParse({ ...VALID_PAYLOAD, receipt_number: '' }).success).toBe(
			false
		);
		expect(RecordPaymentSchema.safeParse({ ...VALID_PAYLOAD, receipt_number: '   ' }).success).toBe(
			false
		);
		const rest: Record<string, unknown> = { ...VALID_PAYLOAD };
		delete rest.receipt_number;
		expect(RecordPaymentSchema.safeParse(rest).success).toBe(false);
	});

	it('rejects a receipt number over 100 characters', () => {
		expect(
			RecordPaymentSchema.safeParse({
				...VALID_PAYLOAD,
				receipt_number: 'R'.repeat(101)
			}).success
		).toBe(false);
	});
});

// ─── computeEwtAmount ────────────────────────────────────────────────────────

describe('computeEwtAmount', () => {
	it('returns 0 for a null or zero rate', () => {
		expect(computeEwtAmount(11200, null)).toBe(0);
		expect(computeEwtAmount(11200, 0)).toBe(0);
	});

	it('computes 2% and 10% withholding', () => {
		expect(computeEwtAmount(11200, 0.02)).toBe(224);
		expect(computeEwtAmount(11200, 0.1)).toBe(1120);
	});

	it('rounds to two decimals', () => {
		expect(computeEwtAmount(333.33, 0.02)).toBe(6.67);
	});

	it('returns 0 for non-positive or non-finite amounts', () => {
		expect(computeEwtAmount(0, 0.02)).toBe(0);
		expect(computeEwtAmount(Number.NaN, 0.02)).toBe(0);
	});
});

// ─── isProofPathForInvoice ───────────────────────────────────────────────────

describe('isProofPathForInvoice', () => {
	it('accepts a well-formed path under the invoice prefix', () => {
		expect(
			isProofPathForInvoice(`${INVOICE_ID}/33333333-3333-4333-8333-333333333333.png`, INVOICE_ID)
		).toBe(true);
	});

	it('rejects a path belonging to a different invoice', () => {
		expect(
			isProofPathForInvoice(`${OTHER_ID}/33333333-3333-4333-8333-333333333333.png`, INVOICE_ID)
		).toBe(false);
	});

	it('rejects malformed paths and non-raster extensions like .svg or .html', () => {
		expect(isProofPathForInvoice('receipts/x.png', INVOICE_ID)).toBe(false);
		expect(isProofPathForInvoice(`${INVOICE_ID}/../etc/passwd`, INVOICE_ID)).toBe(false);
		expect(
			isProofPathForInvoice(`${INVOICE_ID}/33333333-3333-4333-8333-333333333333.svg`, INVOICE_ID)
		).toBe(false);
		expect(
			isProofPathForInvoice(`${INVOICE_ID}/33333333-3333-4333-8333-333333333333.html`, INVOICE_ID)
		).toBe(false);
	});
});

describe('isAllowedProofFileMetadata & validateProofFileBytes', () => {
	it('accepts valid PNG/JPEG/WebP proofs and rejects SVG or renamed active content', () => {
		expect(isAllowedProofFileMetadata({ name: 'receipt.png', type: 'image/png' })).toBe(true);
		expect(isAllowedProofFileMetadata({ name: 'receipt.jpg', type: 'image/jpeg' })).toBe(true);
		expect(isAllowedProofFileMetadata({ name: 'receipt.webp', type: 'image/webp' })).toBe(true);
		expect(isAllowedProofFileMetadata({ name: 'xss.svg', type: 'image/svg+xml' })).toBe(false);
		expect(isAllowedProofFileMetadata({ name: 'xss.svg', type: 'image/png' })).toBe(false);
		expect(isAllowedProofFileMetadata({ name: 'receipt.pdf', type: 'application/pdf' })).toBe(
			false
		);

		const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const svgBytes = new TextEncoder().encode('<svg onload=alert(1)></svg>');
		expect(validateProofFileBytes(pngBytes, 'receipt.png', 'image/png')).toBeNull();
		expect(validateProofFileBytes(svgBytes, 'receipt.png', 'image/png')).toBe(
			'"receipt.png" is not allowed to be uploaded.'
		);
	});
});

// ─── getAgingAlertDays ───────────────────────────────────────────────────────

function invoiceWith(overrides: Partial<Invoice>): Invoice {
	return {
		invoice_id: INVOICE_ID,
		invoice_number: 'SI-0001234',
		client_id: OTHER_ID,
		application_id: OTHER_ID,
		issue_date: '2026-07-01',
		due_date: '2026-07-20',
		status: 'Issued',
		notes: null,
		vatable_sales: 10000,
		vat_amount: 1200,
		vat_exempt_sales: 0,
		zero_rated_sales: 0,
		total_amount: 11200,
		amount_paid: 0,
		ewt_amount: 0,
		created_by: OTHER_ID,
		created_at: '2026-07-01T00:00:00Z',
		updated_at: '2026-07-01T00:00:00Z',
		...overrides
	} as Invoice;
}

describe('getAgingAlertDays', () => {
	const today = new Date('2026-08-03T12:00:00');

	it('returns whole days overdue for an open receivable past its due date', () => {
		expect(getAgingAlertDays(invoiceWith({ status: 'Overdue' }), today)).toBe(14);
	});

	it('alerts for a Partially Paid invoice past its due date', () => {
		expect(
			getAgingAlertDays(invoiceWith({ status: 'Partially Paid', amount_paid: 5000 }), today)
		).toBe(14);
	});

	it('alerts for an Issued invoice whose status flag never flipped (drift case)', () => {
		expect(getAgingAlertDays(invoiceWith({ status: 'Issued' }), today)).toBe(14);
	});

	it('returns 0 when the invoice is not yet due', () => {
		expect(getAgingAlertDays(invoiceWith({ due_date: '2026-08-20' }), today)).toBe(0);
	});

	it('returns 0 without a due date', () => {
		expect(getAgingAlertDays(invoiceWith({ due_date: null }), today)).toBe(0);
	});

	it('returns 0 for non-receivable statuses even when past due', () => {
		expect(getAgingAlertDays(invoiceWith({ status: 'Draft' }), today)).toBe(0);
		expect(getAgingAlertDays(invoiceWith({ status: 'Paid', amount_paid: 11200 }), today)).toBe(0);
		expect(getAgingAlertDays(invoiceWith({ status: 'Cancelled' }), today)).toBe(0);
	});
});

// ─── Display number helpers ──────────────────────────────────────────────────

describe('getInvoiceDisplayNumber', () => {
	it('returns the entered invoice number', () => {
		expect(getInvoiceDisplayNumber({ invoice_number: 'SI-0001234' })).toBe('SI-0001234');
	});

	it('trims surrounding whitespace', () => {
		expect(getInvoiceDisplayNumber({ invoice_number: '  SI-0001234  ' })).toBe('SI-0001234');
	});

	it('returns null when blank or missing', () => {
		expect(getInvoiceDisplayNumber({ invoice_number: null })).toBeNull();
		expect(getInvoiceDisplayNumber({ invoice_number: '   ' })).toBeNull();
	});
});

describe('getReceiptDisplayNumber', () => {
	it('returns the entered receipt number', () => {
		expect(getReceiptDisplayNumber({ receipt_number: 'OR-0004321' })).toBe('OR-0004321');
	});

	it('returns null when blank or missing', () => {
		expect(getReceiptDisplayNumber({ receipt_number: null })).toBeNull();
		expect(getReceiptDisplayNumber({ receipt_number: '   ' })).toBeNull();
	});
});
