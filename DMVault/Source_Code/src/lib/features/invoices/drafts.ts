import { z } from 'zod';
import { LINE_ITEM_TYPES, type LineItemDraft } from './create';

/**
 * New-invoice draft persistence - a single localStorage JSON snapshot
 * (no IndexedDB tier: unlike the intake wizard there are no staged files).
 * Keys are namespaced per user so staff sharing a browser never see each
 * other's in-progress invoices.
 */

export const INVOICE_DRAFT_VERSION = 1;

const DraftLineItemSchema = z.object({
	id: z.string(),
	description: z.string(),
	quantity: z.number(),
	unit_cost: z.number(),
	line_type: z.enum(LINE_ITEM_TYPES),
	is_vatable: z.boolean()
});

export const InvoiceDraftSchema = z.object({
	version: z.literal(INVOICE_DRAFT_VERSION),
	savedAt: z.string(),
	clientId: z.string(),
	applicationId: z.string(),
	// Defaulted (not required) so drafts saved before this field was renamed
	// (formerly `officialInvoiceNumber`) still parse and remain resumable.
	invoiceNumber: z.string().default(''),
	issueDate: z.string(),
	dueDate: z.string(),
	notes: z.string(),
	lineItems: z.array(DraftLineItemSchema)
});

export type InvoiceDraft = z.infer<typeof InvoiceDraftSchema>;

/** localStorage key for a user's invoice draft snapshot. */
export function invoiceDraftKey(userId: string): string {
	return `dmvault:invoice-draft:${userId}`;
}

export function loadInvoiceDraft(userId: string): InvoiceDraft | null {
	try {
		const raw = localStorage.getItem(invoiceDraftKey(userId));
		if (!raw) return null;
		const parsed = InvoiceDraftSchema.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

export function saveInvoiceDraft(userId: string, draft: InvoiceDraft): void {
	try {
		localStorage.setItem(invoiceDraftKey(userId), JSON.stringify(draft));
	} catch (e) {
		// Quota errors are non-fatal - the form still works, the draft just
		// stops persisting until storage frees up.
		console.warn('Failed to persist invoice draft:', e);
	}
}

export function clearInvoiceDraft(userId: string): void {
	try {
		localStorage.removeItem(invoiceDraftKey(userId));
	} catch {
		/* storage unavailable - nothing to clear */
	}
}

/** A draft with no meaningful content is not worth prompting to resume. */
export function isInvoiceDraftMeaningful(draft: InvoiceDraft | null): draft is InvoiceDraft {
	if (!draft) return false;
	if (draft.clientId || draft.applicationId) return true;
	if (draft.invoiceNumber.trim() !== '') return true;
	if (draft.notes.trim() !== '') return true;
	return draft.lineItems.some(
		(item) => item.description.trim() !== '' || item.unit_cost > 0 || item.quantity > 1
	);
}

/** Builds the persistable snapshot from the current form fields. */
export function buildInvoiceDraft(fields: {
	clientId: string;
	applicationId: string;
	invoiceNumber: string;
	issueDate: string;
	dueDate: string;
	notes: string;
	lineItems: LineItemDraft[];
}): InvoiceDraft {
	return {
		version: INVOICE_DRAFT_VERSION,
		savedAt: new Date().toISOString(),
		clientId: fields.clientId,
		applicationId: fields.applicationId,
		invoiceNumber: fields.invoiceNumber,
		issueDate: fields.issueDate,
		dueDate: fields.dueDate,
		notes: fields.notes,
		lineItems: fields.lineItems.map((item) => ({ ...item }))
	};
}
