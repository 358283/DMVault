import type { SupabaseClient } from '@supabase/supabase-js';
import { dispatchWorkflow } from '$lib/server/services/github-actions';
import { insertAuditLog } from '$lib/server/services/audit';

export type IntegrityScanTriggerResult =
	| { status: 'dispatched' }
	| { status: 'already_running' }
	| { status: 'dispatch_failed'; error: unknown };

export interface TriggerIntegrityScanParams {
	actorId: string;
	actorEmail: string | undefined;
	ipAddress: string;
}

/**
 * Shared on-demand integrity-scan trigger for `/files` and `/system/security`.
 * Rate-limits to one running scan started in the last 15 minutes, dispatches
 * `integrity-scan.yml`, and writes the `Triggered Integrity Scan` audit entry.
 */
export async function triggerIntegrityScan(
	supabase: SupabaseClient,
	{ actorId, actorEmail, ipAddress }: TriggerIntegrityScanParams
): Promise<IntegrityScanTriggerResult> {
	const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
	const { data: activeScans, error: activeCheckError } = await supabase
		.schema('api')
		.from('file_integrity_scans')
		.select('scan_id')
		.eq('status', 'running')
		.gt('started_at', fifteenMinutesAgo);

	if (activeCheckError) {
		console.error('Active scan check error:', activeCheckError);
	}
	if (activeScans && activeScans.length > 0) {
		return { status: 'already_running' };
	}

	try {
		await dispatchWorkflow('integrity-scan.yml', {});
	} catch (error) {
		console.error('Failed to dispatch integrity scan workflow:', error);
		return { status: 'dispatch_failed', error };
	}

	await insertAuditLog(supabase, {
		actorId,
		details: `${actorEmail ?? 'A user'} triggered a manual storage integrity scan`,
		severityLevel: 'notice',
		ipAddress,
		eventType: 'Triggered Integrity Scan'
	});

	return { status: 'dispatched' };
}
