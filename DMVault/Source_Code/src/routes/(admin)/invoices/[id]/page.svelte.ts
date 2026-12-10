import { invalidate } from '$app/navigation';
import { deserialize } from '$app/forms';
import { toast } from 'svelte-sonner';
import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
import {
	buildProofPath,
	isAllowedProofFileMetadata,
	proofMimeTypeForFile,
	validateProofFileBytes
} from '$lib/features/invoices/payments';
import { fileNotAllowedError } from '$lib/features/files/vault';
import {
	getReceiptDisplayNumber,
	type Invoice,
	type InvoicePayment
} from '$lib/features/invoices/types';
import type { PaymentFormValues } from '$lib/features/invoices/components/RecordPaymentDialog.svelte';

/**
 * Companion state for the invoice detail page: dialog/lightbox visibility and
 * the send / record-payment flows (proof upload → JSON payload → action).
 */
export class InvoiceDetailPageState {
	paymentDialogOpen = $state(false);
	cancelDialogOpen = $state(false);
	actionLoading = $state(false);

	lightboxOpen = $state(false);
	lightboxPath = $state<string | null>(null);
	lightboxReceipt = $state<string | null>(null);

	constructor(private invoice: Invoice) {}

	openProofLightbox(payment: InvoicePayment) {
		this.lightboxPath = payment.proof_image_path;
		this.lightboxReceipt = getReceiptDisplayNumber(payment);
		this.lightboxOpen = true;
	}

	async sendInvoice() {
		this.actionLoading = true;
		try {
			const formData = new FormData();
			formData.set('invoice_id', this.invoice.invoice_id);

			const res = await fetch('?/sendInvoice', { method: 'POST', body: formData });
			const result = deserialize(await res.text());

			if (result.type === 'failure') {
				toast.error((result.data as { message?: string })?.message ?? 'Failed to send.');
				return;
			}
			toast.success('Invoice marked as sent.');
			await invalidate('db:invoice-detail');
		} finally {
			this.actionLoading = false;
		}
	}

	async recordPayment(values: PaymentFormValues) {
		this.actionLoading = true;
		try {
			// Upload the proof image first - the payment row only references the
			// path after the blob actually landed in the bucket.
			let proofPath: string | null = null;
			if (values.proofFile) {
				if (!isAllowedProofFileMetadata(values.proofFile)) {
					toast.error(fileNotAllowedError(values.proofFile.name));
					return;
				}
				const bytes = new Uint8Array(await values.proofFile.arrayBuffer());
				const contentError = validateProofFileBytes(
					bytes,
					values.proofFile.name,
					values.proofFile.type
				);
				if (contentError) {
					toast.error(contentError);
					return;
				}

				const supabase = createBrowserSupabaseClient();
				proofPath = buildProofPath(this.invoice.invoice_id, values.proofFile.name);
				const { error: uploadError } = await supabase.storage
					.from('payment-proofs')
					.upload(proofPath, values.proofFile, {
						contentType: proofMimeTypeForFile(values.proofFile.name)
					});

				if (uploadError) {
					toast.error('Failed to upload the proof image: ' + uploadError.message);
					return;
				}
			}

			const payload = {
				invoice_id: this.invoice.invoice_id,
				amount: values.amount,
				receipt_number: values.receipt_number,
				payment_date: values.payment_date,
				payment_method: values.payment_method,
				ewt_rate: values.ewt_rate,
				ewt_amount: values.ewt_rate ? Math.round(values.amount * values.ewt_rate * 100) / 100 : 0,
				notes: values.notes,
				proof_image_path: proofPath
			};

			const formData = new FormData();
			formData.set('payload', JSON.stringify(payload));

			const res = await fetch('?/recordPayment', { method: 'POST', body: formData });
			const result = deserialize(await res.text());

			if (result.type === 'failure') {
				toast.error((result.data as { message?: string })?.message ?? 'Failed to record.');
				return;
			}

			const receiptNumber =
				result.type === 'success'
					? ((result.data as { receiptNumber?: string } | undefined)?.receiptNumber ?? '')
					: '';
			toast.success(`Payment recorded.${receiptNumber ? ` Receipt: ${receiptNumber}` : ''}`);
			this.paymentDialogOpen = false;
			await invalidate('db:invoice-detail');
		} finally {
			this.actionLoading = false;
		}
	}
}
