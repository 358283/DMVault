import { isIP } from 'node:net';
import { error, fail } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { hasPermission } from '$lib/constants/permissions';
import { BlockIpSchema, type BlockIpExpiry } from '$lib/features/audit-logs/types';
import {
	fetchAuditLogActors,
	fetchAuditLogEventTypes,
	fetchAuditLogs,
	parseAuditLogQuery
} from '$lib/server/queries/audit';
import { fetchBlockedIps } from '$lib/server/queries/blocked-ips';
import { insertAuditLog } from '$lib/server/services/audit';
import { invalidateBlockedIpCache } from '$lib/server/services/blocked-ip';
import { resolveIpLocations } from '$lib/server/services/geoip';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermissions
} from '$lib/server/services/permissions';
import { firstMarkupField } from '$lib/utils/input-injection';
import { normalizeIp } from '$lib/utils/ip';

export interface AuditLogStats {
	total_events: number;
	security_alerts: number;
	system_warnings: number;
	verified_hashes: number;
}

const BLOCK_EXPIRY_MS: Record<BlockIpExpiry, number | null> = {
	'24h': 24 * 60 * 60 * 1000,
	'7d': 7 * 24 * 60 * 60 * 1000,
	'30d': 30 * 24 * 60 * 60 * 1000,
	permanent: null
};

function resolveBlockExpiry(value: BlockIpExpiry): string | null {
	const ms = BLOCK_EXPIRY_MS[value];
	return ms === null ? null : new Date(Date.now() + ms).toISOString();
}

export const load = (async ({ url, depends, locals: { supabase } }) => {
	depends('db:audit-logs');

	// Distinguish "could not verify" from "verified: denied": a transport
	// failure (e.g. an undici ConnectTimeoutError on a Supabase blip) must not
	// surface as 403 — that reads as a permission decision and hides the real
	// cause. 503 is honest and retryable; RLS still gates the actual data.
	const check = await verifyPermissions(supabase);
	if (check.status === 'unavailable') error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);

	const permissions = check.permissions;
	if (!hasPermission(permissions, 'audit_logs.view')) {
		error(403, 'Unauthorized access to audit logs');
	}

	const canBlockIp = hasPermission(permissions, 'security.ip_block');
	const canViewUsers = hasPermission(permissions, 'users.view');
	const parsedOptions = parseAuditLogQuery(url.searchParams);
	const [result, statsResult, eventTypeOptions, actorOptions, blockedIps] = await Promise.all([
		fetchAuditLogs(supabase, parsedOptions),
		supabase.schema('api').rpc('get_audit_log_stats'),
		// Filter vocabularies derived from the trail itself (audit_logs.view-gated).
		fetchAuditLogEventTypes(supabase),
		fetchAuditLogActors(supabase),
		canBlockIp ? fetchBlockedIps(supabase) : Promise.resolve([])
	]);

	// GeoIP enrichment is best-effort: each unique IP resolves via ipwho.is
	// with a hard timeout, so a slow lookup never blocks the page.
	const locations = await resolveIpLocations(result.logs.map((log) => log.ip_address));
	const logs = result.logs.map((log) => ({
		...log,
		ip_location: log.ip_address ? (locations.get(log.ip_address) ?? null) : null
	}));

	const stats: AuditLogStats = (statsResult.data as AuditLogStats) ?? {
		total_events: 0,
		security_alerts: 0,
		system_warnings: 0,
		verified_hashes: 0
	};

	return {
		logs,
		totalCount: result.totalCount,
		page: parsedOptions.page,
		pageSize: parsedOptions.pageSize,
		filters: parsedOptions,
		eventTypeOptions,
		actorOptions,
		permissions,
		canBlockIp,
		canViewUsers,
		blockedIps,
		stats,
		error: result.error
	};
}) satisfies PageServerLoad;

export const actions = {
	blockIp: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		// `security.ip_block` alone is not enough: the RPC reads the source
		// audit entry, so the caller must also be able to view the trail.
		const check = await verifyPermissions(supabase);
		if (check.status === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (
			!hasPermission(check.permissions, 'audit_logs.view') ||
			!hasPermission(check.permissions, 'security.ip_block')
		) {
			return fail(403, { message: 'You do not have permission to block IP addresses.' });
		}

		const { session } = await safeGetSession();
		if (!session) {
			return fail(401, { message: 'Your session has expired. Sign in again.' });
		}

		const form = await superValidate(request, zod(BlockIpSchema));
		if (!form.valid) {
			return fail(400, { message: 'Invalid block request.' });
		}

		// The self-block guard is enforced inside the RPC; resolving the
		// caller's address here also gives the injection audit a real IP.
		let actorIp: string;
		try {
			actorIp = normalizeIp(getClientAddress());
		} catch {
			return fail(400, { message: 'Could not verify your IP address. Try again.' });
		}
		if (isIP(actorIp) === 0) {
			return fail(400, { message: 'Could not verify your IP address. Try again.' });
		}

		const markup = firstMarkupField([['reason', form.data.reason]]);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `Blocked IP action rejected input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress: actorIp,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, { message: `"${markup.field}" contains disallowed HTML/script content.` });
		}

		const { data, error: rpcError } = await supabase.schema('api').rpc('block_ip', {
			p_log_id: form.data.log_id,
			p_actor_ip: actorIp,
			p_reason: form.data.reason || null,
			p_expires_at: resolveBlockExpiry(form.data.expires_in)
		});

		if (rpcError) {
			console.error('Failed to block IP:', rpcError);
			return fail(500, { message: 'Failed to block IP address.' });
		}

		const status = (data as { status?: string } | null)?.status;
		switch (status) {
			case 'blocked':
				invalidateBlockedIpCache();
				return { success: true, message: 'IP address blocked.' };
			case 'already_blocked':
				return fail(409, { message: 'This IP address is already blocked.' });
			case 'self_ip':
				return fail(400, { message: 'You cannot block your own IP address.' });
			case 'no_ip':
				return fail(400, { message: 'This audit entry has no IP address to block.' });
			case 'invalid_ip':
				return fail(400, { message: 'This IP address cannot be blocked.' });
			case 'invalid_expiry':
				return fail(400, { message: 'Invalid block expiry.' });
			case 'invalid_reason':
				return fail(400, { message: 'The reason is too long.' });
			case 'not_found':
				return fail(404, { message: 'Audit entry not found.' });
			case 'actor_ip_unavailable':
				return fail(400, { message: 'Could not verify your IP address. Try again.' });
			default:
				console.error('Unexpected block_ip response:', data);
				return fail(500, { message: 'Failed to block IP address.' });
		}
	}
} satisfies Actions;
