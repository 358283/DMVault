import { z } from 'zod';
import {
	extractFileExtension,
	fileNotAllowedError,
	hasActiveContentSignature,
	matchesFileMagicBytes
} from '$lib/features/files/vault';
import { containsMarkup } from '$lib/utils/input-injection';

/**
 * Everything the Record Payment workflow needs: legacy payment-method/EWT
 * constants, the strict server-side payload schema (mass-assignment guard),
 * EWT math, and payment-proof storage path helpers.
 */

// ─── Constants (ported from the legacy system) ────────────────────────────────

export const PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Check', 'Online'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const EWT_RATES = [
	{ label: 'None', value: 0 },
	{ label: '2% EWT', value: 0.02 },
	{ label: '10% EWT', value: 0.1 }
] as const;

// ─── Record payment payload (server-side, strict) ─────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Raster image extensions allowed for payment proofs. Excludes `svg` and all
 * active/document formats so plaintext proof blobs in Supabase Storage can
 * never execute script if opened directly.
 */
export const ALLOWED_PROOF_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;
export const ALLOWED_PROOF_MIME_TYPES = [
	'image/png',
	'image/jpeg',
	'image/jpg',
	'image/webp'
] as const;

export const PROOF_FILE_ACCEPT = ALLOWED_PROOF_EXTENSIONS.map((ext) => `.${ext}`).join(',');

const ALLOWED_PROOF_EXT_SET: ReadonlySet<string> = new Set(ALLOWED_PROOF_EXTENSIONS);
const ALLOWED_PROOF_MIME_SET: ReadonlySet<string> = new Set(ALLOWED_PROOF_MIME_TYPES);

/** `payment-proofs` object path: "{invoice_id}/{file_uuid}.{png|jpg|jpeg|webp}". */
export const PROOF_PATH_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpe?g|webp)$/i;

export const RecordPaymentSchema = z.object({
	invoice_id: z.uuid(),
	amount: z.number().positive('Payment amount must be greater than 0.').max(99_999_999.99),
	// The real receipt number issued for this payment (official receipt / portal
	// reference). Required: staff enter the official number here directly.
	receipt_number: z
		.string()
		.trim()
		.min(1, 'Receipt number is required.')
		.max(100, 'Receipt number is too long.'),
	payment_date: z.string().regex(DATE_RE, 'Payment date is required.'),
	payment_method: z.enum(PAYMENT_METHODS),
	ewt_rate: z.union([z.literal(0), z.literal(0.02), z.literal(0.1)]).nullable(),
	ewt_amount: z.number().min(0).max(99_999_999.99),
	notes: z.string().trim().max(1000).default(''),
	proof_image_path: z
		.string()
		.regex(PROOF_PATH_RE, 'Invalid proof image path.')
		.nullable()
		.default(null)
});

export type RecordPaymentPayload = z.infer<typeof RecordPaymentSchema>;

/** EWT withheld on a payment of `amount` at `rate` (2-decimal rounding). */
export function computeEwtAmount(amount: number, rate: number | null): number {
	if (!rate || rate <= 0 || !Number.isFinite(amount) || amount <= 0) return 0;
	return Math.round(amount * rate * 100) / 100;
}

/**
 * True when `path` is a well-formed proof path belonging to `invoiceId`.
 * The server re-checks this before persisting - a client can only ever
 * reference proofs it uploaded under the current invoice's prefix.
 */
export function isProofPathForInvoice(path: string, invoiceId: string): boolean {
	return PROOF_PATH_RE.test(path) && path.startsWith(`${invoiceId}/`);
}

/** Builds the storage path for a new proof upload (client-side helper). */
export function buildProofPath(invoiceId: string, fileName: string): string {
	const rawExt = extractFileExtension(fileName);
	const ext = ALLOWED_PROOF_EXT_SET.has(rawExt) ? rawExt : 'png';
	return `${invoiceId}/${crypto.randomUUID()}.${ext}`;
}

/** Canonical MIME type for a validated proof image extension. */
export function proofMimeTypeForFile(fileName: string): 'image/png' | 'image/jpeg' | 'image/webp' {
	const ext = extractFileExtension(fileName);
	if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
	if (ext === 'webp') return 'image/webp';
	return 'image/png';
}

/** Synchronous metadata check for payment proof files (rejects SVG/HTML/etc.). */
export function isAllowedProofFileMetadata(file: { name: string; type?: string }): boolean {
	if (!file.name || containsMarkup(file.name)) return false;
	const ext = extractFileExtension(file.name);
	if (!ext || !ALLOWED_PROOF_EXT_SET.has(ext)) return false;

	const rawMime = (file.type ?? '').split(';')[0].trim().toLowerCase();
	if (rawMime && !ALLOWED_PROOF_MIME_SET.has(rawMime)) return false;

	return true;
}

/**
 * Full content + magic-byte validation for payment proof images. Rejects
 * renamed SVGs/HTML files and verifies PNG/JPEG/WebP file signatures.
 */
export function validateProofFileBytes(
	bytes: Uint8Array,
	fileName: string,
	mimeType?: string
): string | null {
	if (!isAllowedProofFileMetadata({ name: fileName, type: mimeType })) {
		return fileNotAllowedError(fileName);
	}
	const ext = extractFileExtension(fileName);
	if (hasActiveContentSignature(bytes) || !matchesFileMagicBytes(bytes, ext)) {
		return fileNotAllowedError(fileName);
	}
	return null;
}
