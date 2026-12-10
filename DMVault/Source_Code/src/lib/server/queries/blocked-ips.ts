import type { SupabaseClient } from '@supabase/supabase-js';
import type { BlockedIpEntry } from '$lib/features/security/types';

/**
 * Active IP blocks for the audit-log UI (blocked badge / disabled ban button).
 *
 * Best-effort decoration: a failed read returns an empty list so the page
 * still renders. The `api.block_ip` RPC remains the authority and returns
 * `already_blocked` if the UI misses an existing row.
 */
export async function fetchBlockedIps(supabase: SupabaseClient): Promise<string[]> {
	const { data, error } = await supabase.schema('api').from('blocked_ips').select('ip_address');

	if (error) {
		console.error('Failed to load blocked IPs:', error);
		return [];
	}

	return (data ?? [])
		.map((row: { ip_address?: unknown }) => row.ip_address)
		.filter((ip): ip is string => typeof ip === 'string');
}

export interface BlockedIpListResult {
	entries: BlockedIpEntry[];
	error: string | null;
}

/**
 * Detailed active blocks for the Security page.
 *
 * Unlike `fetchBlockedIps` (the audit-log badge decoration), this read is
 * gated on `security.view` and resolves the blocker's display name inside the
 * RPC, so the page does not depend on `users.view`.
 */
export async function fetchBlockedIpEntries(
	supabase: SupabaseClient
): Promise<BlockedIpListResult> {
	const { data, error } = await supabase.schema('api').rpc('list_blocked_ips');

	if (error) {
		console.error('Failed to load blocked IP entries:', error);
		return { entries: [], error: 'Failed to load blocked IP addresses.' };
	}

	return { entries: (data ?? []) as BlockedIpEntry[], error: null };
}
