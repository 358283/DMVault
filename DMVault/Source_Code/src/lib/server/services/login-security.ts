import type { SupabaseClient } from '@supabase/supabase-js';
import { LOGGED_IN_EVENT_TYPE, NEW_IP_LOGIN_EVENT_TYPE } from '$lib/features/audit-logs/types';
import { insertAuditLog } from './audit';
import { sendNewIpLoginEmail } from './email';
import { insertNotificationBatch } from './notifications';

export const NEW_IP_LOGIN_NOTIFICATION_TITLE = 'New sign-in from a new IP address';

export interface RecordSuccessfulLoginParams {
	supabase: SupabaseClient;
	actorId: string;
	actorName: string;
	actorEmail: string | null;
	ipAddress: string;
	/** Existing standard login description, e.g. "Ada Lovelace Logged In (2FA Verified)". */
	details: string;
	siteUrl: string;
}

interface PreviousLoginIp {
	found: boolean;
	ip: string | null;
}

/**
 * Reads the account's most recent successful-login IP from the audit trail.
 * RLS (`audit_logs_select_own`) scopes the read to the caller's own rows.
 * Any failure is reported as "no prior login" so it can never block sign-in.
 */
async function fetchMostRecentLoginIp(
	supabase: SupabaseClient,
	actorId: string
): Promise<PreviousLoginIp> {
	try {
		const { data, error } = await supabase
			.schema('api')
			.from('audit_logs')
			.select('ip_address')
			.eq('actor_id', actorId)
			.eq('event_type', LOGGED_IN_EVENT_TYPE)
			.order('timestamp', { ascending: false })
			.limit(1);

		if (error) {
			console.error('Failed to read the previous login IP:', error);
			return { found: false, ip: null };
		}

		const row = (data ?? [])[0] as { ip_address?: string | null } | undefined;
		return row ? { found: true, ip: row.ip_address ?? null } : { found: false, ip: null };
	} catch (error) {
		console.error('Failed to read the previous login IP:', error);
		return { found: false, ip: null };
	}
}

async function sendLoginAlertEmail(
	params: RecordSuccessfulLoginParams,
	previousIp: string | null
): Promise<void> {
	if (!params.actorEmail) return;

	try {
		const result = await sendNewIpLoginEmail({
			to: params.actorEmail,
			recipientName: params.actorName,
			ipAddress: params.ipAddress,
			previousIp,
			siteUrl: params.siteUrl
		});
		if (!result.success) {
			console.error('Failed to send the new-IP login alert email:', result.error);
		}
	} catch (error) {
		console.error('Failed to send the new-IP login alert email:', error);
	}
}

/**
 * Records a completed sign-in and, when the IP differs from the account's most
 * recent login, appends a `Login From New IP` warning plus in-app and email
 * alerts. The first-ever login establishes the baseline silently.
 *
 * Every alert is best-effort: delivery failures are logged and never prevent
 * the caller from finishing the sign-in.
 */
export async function recordSuccessfulLogin(params: RecordSuccessfulLoginParams): Promise<void> {
	const previous = await fetchMostRecentLoginIp(params.supabase, params.actorId);

	try {
		await insertAuditLog(params.supabase, {
			actorId: params.actorId,
			details: params.details,
			severityLevel: 'notice',
			ipAddress: params.ipAddress,
			eventType: LOGGED_IN_EVENT_TYPE
		});
	} catch (error) {
		console.error('Failed to record the successful login:', error);
	}

	if (!previous.found || previous.ip === params.ipAddress) return;

	const previousLabel = previous.ip ?? 'unknown';

	try {
		await insertAuditLog(params.supabase, {
			actorId: params.actorId,
			details: `${params.actorName} logged in from a new IP address ${params.ipAddress} (previous IP: ${previousLabel})`,
			changes: { 'IP Address': { old: previous.ip, new: params.ipAddress } },
			severityLevel: 'warning',
			ipAddress: params.ipAddress,
			eventType: NEW_IP_LOGIN_EVENT_TYPE
		});
	} catch (error) {
		console.error('Failed to record the new-IP login audit entry:', error);
	}

	await Promise.allSettled([
		insertNotificationBatch(params.supabase, [params.actorId], {
			actorId: params.actorId,
			title: NEW_IP_LOGIN_NOTIFICATION_TITLE,
			message: `You signed in from ${params.ipAddress} (previous IP: ${previousLabel}). If this wasn't you, change your password immediately.`,
			link: '/account/settings'
		}),
		sendLoginAlertEmail(params, previous.ip)
	]);
}
