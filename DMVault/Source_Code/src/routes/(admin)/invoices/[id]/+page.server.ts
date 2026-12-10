import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { fetchInvoiceActivity, fetchInvoiceDetail } from '$lib/server/queries/invoices';
import { RecordPaymentSchema, isProofPathForInvoice } from '$lib/features/invoices/payments';
import { getInvoiceBalance } from '$lib/features/invoices/types';
import { hasPermission } from '$lib/constants/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { formatName } from '$lib/utils/formatter';

export const load = (async ({ params, depends, parent, locals: { supabase } }) => {
	depends('db:invoice-detail');

	// UUID-only routing: anything that is not a valid UUID is a plain 404.
	const parsedId = z.uuid().safeParse(params.id);
	if (!parsedId.success) error(404, 'Invoice not found.');

	const detail = await fetchInvoiceDetail(supabase, parsedId.data);

	// Null means the row does not exist OR is hidden by RLS - both surface as
	// 404 so the invoice's existence is never leaked.
	if (!detail) error(404, 'Invoice not found.');

	const { permissions } = await parent();
	const canViewActivity = hasPermission(permissions, 'audit_logs.view');

	// Skipped entirely without audit_logs.view - the UI renders a locked state
	// instead of a misleading empty feed (RLS would silently return zero rows).
	const activity =
		canViewActivity && detail.invoice.invoice_number
			? await fetchInvoiceActivity(supabase, detail.invoice.invoice_number)
			: null;

	return {
		...detail,
		activity,
		canEdit: hasPermission(permissions, 'invoices.edit')
	};
}) satisfies PageServerLoad;

/** Resolves the actor's display name for audit entries. */
async function getActorName(
	supabase: App.Locals['supabase'],
	fallbackEmail: string | undefined
): Promise<string> {
	const { data: profile } = await supabase.schema('api').rpc('get_my_profile');
	const actor = Array.isArray(profile) ? profile[0] : profile;
	return actor
		? formatName(actor.first_name ?? '', actor.middle_name, actor.last_name ?? '')
		: (fallbackEmail ?? 'Unknown');
}

function normalizeIp(ipAddress: string): string {
	return ipAddress === '::1' ? '127.0.0.1' : ipAddress;
}

/**
 * Audit-log reference for an invoice: the invoice number entered by staff.
 */
function invoiceAuditRef(invoice: { invoice_number: string | null }): string {
	return invoice.invoice_number ?? 'unknown';
}

export const actions = {
	sendInvoice: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'invoices.edit');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to edit invoices.' });
		}

		const formData = await request.formData();
		const invoiceId = z.uuid().safeParse(formData.get('invoice_id'));
		if (!invoiceId.success) return fail(400, { message: 'Invalid invoice.' });

		// Only a Draft can be marked as sent - re-read server-side so a stale
		// page can never resurrect a Cancelled/Paid invoice into Issued.
		const { data: current, error: fetchError } = await supabase
			.schema('api')
			.from('invoices')
			.select('status, invoice_number')
			.eq('invoice_id', invoiceId.data)
			.maybeSingle();

		if (fetchError) {
			console.error('Failed to re-read invoice before send:', fetchError);
			return fail(500, { message: 'Failed to verify the invoice. Please try again.' });
		}
		if (!current) return fail(404, { message: 'Invoice not found.' });
		if (current.status !== 'Draft') {
			return fail(409, { message: `Only draft invoices can be marked as sent.` });
		}

		const { error: updateError } = await supabase
			.schema('api')
			.from('invoices')
			.update({ status: 'Issued', updated_at: new Date().toISOString() })
			.eq('invoice_id', invoiceId.data);

		if (updateError) {
			console.error('Failed to mark invoice as sent:', updateError);
			return fail(500, { message: 'Failed to mark the invoice as sent. Please try again.' });
		}

		const actorName = await getActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Sent Invoice ${invoiceAuditRef(current)}`,
			severityLevel: 'notice',
			ipAddress: normalizeIp(getClientAddress()),
			eventType: 'Edited Invoice'
		});

		return { success: true };
	},

	cancelInvoice: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'invoices.edit');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to edit invoices.' });
		}

		const formData = await request.formData();
		const invoiceId = z.uuid().safeParse(formData.get('invoice_id'));
		if (!invoiceId.success) return fail(400, { message: 'Invalid invoice.' });

		const { data: current, error: fetchError } = await supabase
			.schema('api')
			.from('invoices')
			.select('status, invoice_number')
			.eq('invoice_id', invoiceId.data)
			.maybeSingle();

		if (fetchError) {
			console.error('Failed to re-read invoice before cancel:', fetchError);
			return fail(500, { message: 'Failed to verify the invoice. Please try again.' });
		}
		if (!current) return fail(404, { message: 'Invoice not found.' });
		if (current.status === 'Paid' || current.status === 'Cancelled') {
			return fail(409, {
				message: `A ${current.status.toLowerCase()} invoice can no longer be cancelled.`
			});
		}

		const { error: updateError } = await supabase
			.schema('api')
			.from('invoices')
			.update({ status: 'Cancelled', updated_at: new Date().toISOString() })
			.eq('invoice_id', invoiceId.data);

		if (updateError) {
			console.error('Failed to cancel invoice:', updateError);
			return fail(500, { message: 'Failed to cancel the invoice. Please try again.' });
		}

		const actorName = await getActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Cancelled Invoice ${invoiceAuditRef(current)}`,
			severityLevel: 'warning',
			ipAddress: normalizeIp(getClientAddress()),
			eventType: 'Cancelled Invoice'
		});

		return { success: true };
	},

	recordPayment: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized.' });
		const verdict = await verifyPermission(supabase, 'invoices.edit');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to edit invoices.' });
		}

		const formData = await request.formData();
		const payloadJson = formData.get('payload');
		if (typeof payloadJson !== 'string' || !payloadJson) {
			return fail(400, { message: 'Missing payload.' });
		}

		let rawPayload: unknown;
		try {
			rawPayload = JSON.parse(payloadJson);
		} catch {
			return fail(400, { message: 'Invalid payload.' });
		}

		const parsed = RecordPaymentSchema.safeParse(rawPayload);
		if (!parsed.success) {
			return fail(400, { message: parsed.error.issues[0]?.message ?? 'Invalid payment data.' });
		}
		const payload = parsed.data;

		// The invoice must be a payable one - re-read server-side (stale pages
		// and hand-crafted payloads are never trusted).
		const { data: invoice, error: fetchError } = await supabase
			.schema('api')
			.from('invoices')
			.select('status, invoice_number, issue_date, total_amount, amount_paid, ewt_amount')
			.eq('invoice_id', payload.invoice_id)
			.maybeSingle();

		if (fetchError) {
			console.error('Failed to re-read invoice before payment:', fetchError);
			return fail(500, { message: 'Failed to verify the invoice. Please try again.' });
		}
		if (!invoice) return fail(404, { message: 'Invoice not found.' });
		if (invoice.status === 'Draft' || invoice.status === 'Paid' || invoice.status === 'Cancelled') {
			return fail(409, {
				message: `Payments cannot be recorded against a ${invoice.status.toLowerCase()} invoice.`
			});
		}

		// The payment date cannot be backdated before the invoice was issued.
		if (payload.payment_date < invoice.issue_date) {
			return fail(400, {
				message: 'Payment date cannot be before the invoice issue date.'
			});
		}

		// EWT is always recomputed server-side - never trust client arithmetic.
		const ewtAmount = payload.ewt_rate
			? Math.round(payload.amount * payload.ewt_rate * 100) / 100
			: 0;

		const balance = getInvoiceBalance(invoice);
		if (payload.amount + ewtAmount > balance + 0.009) {
			return fail(400, {
				message: `Payment exceeds the outstanding balance of ₱${balance.toFixed(2)}.`
			});
		}

		// A proof path must be well-formed AND live under this invoice's prefix.
		if (
			payload.proof_image_path &&
			!isProofPathForInvoice(payload.proof_image_path, payload.invoice_id)
		) {
			return fail(400, { message: 'Invalid proof image path.' });
		}

		const { data: payment, error: insertError } = await supabase
			.schema('api')
			.from('invoice_payments')
			.insert({
				invoice_id: payload.invoice_id,
				amount: payload.amount,
				receipt_number: payload.receipt_number,
				payment_date: payload.payment_date,
				payment_method: payload.payment_method,
				ewt_amount: ewtAmount,
				ewt_rate: payload.ewt_rate,
				notes: payload.notes || null,
				recorded_by: session.user.id,
				proof_image_path: payload.proof_image_path
			})
			.select('payment_id, receipt_number')
			.single();

		if (insertError || !payment) {
			console.error('Failed to record payment:', insertError);
			return fail(500, { message: 'Failed to record the payment. Please try again.' });
		}

		const actorName = await getActorName(supabase, session.user.email);
		const displayReceipt = payment.receipt_number;
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Recorded Payment ${displayReceipt} for Invoice ${invoiceAuditRef(invoice)}`,
			severityLevel: 'notice',
			ipAddress: normalizeIp(getClientAddress()),
			eventType: 'Recorded Payment'
		});

		return { success: true, receiptNumber: displayReceipt };
	}
} satisfies Actions;
