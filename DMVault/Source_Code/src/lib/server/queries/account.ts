import type { SupabaseClient } from '@supabase/supabase-js';
import {
	SessionInfoSchema,
	type EnrichedSession,
	type SessionInfo
} from '$lib/features/account/types';
import { resolveIpLocations } from '$lib/server/services/geoip';
import { UserActivityEntrySchema, type UserActivityEntry } from '$lib/features/users/types';

/**
 * Lists the caller's own active auth sessions via the two-tier
 * `api.list_my_sessions` RPC (caller-scoped, RLS-equivalent by construction).
 */
export async function fetchMySessions(supabase: SupabaseClient): Promise<SessionInfo[]> {
	const { data, error } = await supabase.schema('api').rpc('list_my_sessions');

	if (error) {
		console.error('Failed to fetch account sessions:', error);
		throw new Error('account_sessions.fetch_failed', { cause: error });
	}

	const sessions: SessionInfo[] = [];
	for (const row of data ?? []) {
		const parsed = SessionInfoSchema.safeParse(row);
		if (parsed.success) {
			sessions.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed list_my_sessions row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return sessions;
}

/**
 * The caller's own audit trail, newest first. Reads through the
 * security_invoker `api.audit_logs` view, where row scoping is enforced by the
 * `audit_logs_select_own` RLS policy (actor_id = auth.uid()).
 */
export async function fetchMyActivity(
	supabase: SupabaseClient,
	userId: string,
	limit = 25
): Promise<UserActivityEntry[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('audit_logs')
		.select('log_id, event_type, details, severity_level, ip_address, "timestamp"')
		.eq('actor_id', userId)
		.order('timestamp', { ascending: false })
		.limit(limit);

	if (error) {
		console.error('Failed to fetch account activity:', error);
		throw new Error('account_activity.fetch_failed', { cause: error });
	}

	const entries: UserActivityEntry[] = [];
	for (const row of data ?? []) {
		const parsed = UserActivityEntrySchema.safeParse(row);
		if (parsed.success) {
			entries.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed audit_logs row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return entries;
}

/**
 * Extracts the `session_id` claim from a Supabase access-token JWT so the UI
 * can flag the caller's current session. Decode-only, as the token was already
 * verified by `safeGetSession`. Pure.
 */
export function getSessionIdFromJwt(accessToken: string): string | null {
	const parts = accessToken.split('.');
	if (parts.length !== 3) return null;
	try {
		const payload: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
		if (payload && typeof payload === 'object' && 'session_id' in payload) {
			const id = (payload as { session_id: unknown }).session_id;
			return typeof id === 'string' ? id : null;
		}
		return null;
	} catch {
		return null;
	}
}

/**
 * Enriches session rows with the this-device flag and an approximate location
 * label (ipwho.is). Private/loopback IPs are labelled locally; unresolved
 * public IPs fall back to null ("Location unavailable" in the UI).
 */
export async function enrichSessions(
	sessions: SessionInfo[],
	currentSessionId: string | null
): Promise<EnrichedSession[]> {
	const locations = await resolveIpLocations(sessions.map((s) => s.ip));

	return sessions.map((s) => ({
		...s,
		is_current: s.session_id === currentSessionId,
		location: s.ip ? (locations.get(s.ip) ?? null) : null
	}));
}
