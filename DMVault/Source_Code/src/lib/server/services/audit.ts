import type { SupabaseClient } from '@supabase/supabase-js';
import type { MarkupKind } from '$lib/utils/input-injection';

export type AuditSeverity = 'warning' | 'danger' | 'neutral' | 'notice';

export interface InsertAuditLogParams {
	/** NULL for pre-authentication events (unknown/automated actor). */
	actorId: string | null;
	details: string;
	changes?: Record<string, { old: unknown; new: unknown }> | null;
	severityLevel?: AuditSeverity;
	ipAddress?: string | null;
	eventType: string;
}

/**
 * Inserts an audit log entry via the `api.audit_logs` view.
 * RLS requires `actor_id` to equal the caller's own user id; entries with a
 * NULL actor (pre-auth events) require the service-role client.
 */
export async function insertAuditLog(
	supabase: SupabaseClient,
	params: InsertAuditLogParams
): Promise<void> {
	const { error } = await supabase
		.schema('api')
		.from('audit_logs')
		.insert({
			actor_id: params.actorId,
			details: params.details,
			changes: params.changes ?? null,
			severity_level: params.severityLevel ?? 'neutral',
			ip_address: params.ipAddress ?? null,
			event_type: params.eventType
		});

	if (error) {
		console.error('Failed to insert audit log:', error);
	}
}

/** Anti-spam window for pre-auth injection audit entries (one per IP per window). */
export const INJECTION_AUDIT_THROTTLE_MS = 15 * 60 * 1000;

export interface ThrottledInjectionAuditParams {
	ipAddress: string;
	field: string;
	kind: MarkupKind;
	/** Truncated offending value, for audit forensics. */
	snippet: string;
}

/**
 * Audits a pre-authentication input-injection attempt (actor NULL) at most
 * once per IP per window. Spam beyond the first attempt is still rejected by
 * the caller, but no further audit rows are written. Requires the service-role
 * client. Returns true when an entry was written.
 */
export async function insertThrottledInjectionAudit(
	supabase: SupabaseClient,
	params: ThrottledInjectionAuditParams
): Promise<boolean> {
	const since = new Date(Date.now() - INJECTION_AUDIT_THROTTLE_MS).toISOString();
	const { data: recent, error: checkError } = await supabase
		.schema('api')
		.from('audit_logs')
		.select('log_id')
		.eq('event_type', 'Input Injection Attempt')
		.eq('ip_address', params.ipAddress)
		.gte('timestamp', since)
		.limit(1);

	if (checkError) {
		console.error('Failed to check recent injection attempts:', checkError);
	}
	if (recent && recent.length > 0) return false;

	await insertAuditLog(supabase, {
		actorId: null,
		details: `Unknown account attempted input injection (${params.kind}) in "${params.field}": "${params.snippet}"`,
		severityLevel: 'warning',
		ipAddress: params.ipAddress,
		eventType: 'Input Injection Attempt'
	});
	return true;
}
