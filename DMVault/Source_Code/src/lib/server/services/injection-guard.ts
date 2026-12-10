import { insertThrottledInjectionAudit } from '$lib/server/services/audit';
import { createServiceClient } from '$lib/server/supabase/admin';
import { firstMarkupField } from '$lib/utils/input-injection';

/**
 * Pre-auth input-injection guard for the auth pages. Hostile markup can never
 * pass `z.email()`, so the scan runs on the RAW field to keep the attempt
 * visible in the audit trail (actor NULL, service client). The audit is
 * throttled — one entry per IP per window — and spam beyond it is still
 * rejected. Callers keep their generic responses so enumeration safety holds.
 */
export async function auditEmailInjectionAttempt(
	request: Request,
	ipAddress: string
): Promise<void> {
	let rawEmail: string;
	try {
		rawEmail = (await request.formData()).get('email')?.toString() ?? '';
	} catch {
		return; // Non-form body — nothing to scan.
	}

	const markup = firstMarkupField([['email', rawEmail]]);
	if (!markup) return;

	try {
		await insertThrottledInjectionAudit(createServiceClient(), {
			ipAddress,
			field: markup.field,
			kind: markup.kind,
			snippet: markup.snippet
		});
	} catch (error) {
		console.error('Failed to audit injection attempt:', error);
	}
}
