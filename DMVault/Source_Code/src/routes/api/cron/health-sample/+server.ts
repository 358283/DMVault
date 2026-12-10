import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/private';
import { createServiceClient } from '$lib/server/supabase/admin';
import { insertNotificationBatch } from '$lib/server/services/notifications';
import {
	STORAGE_LIMIT_BYTES,
	STORAGE_WARN_PCT,
	STORAGE_CRIT_PCT,
	getStorageLevel,
	storagePercent
} from '$lib/features/system/helpers';
import { SystemMetricsSchema } from '$lib/features/system/types';
import { formatBytes } from '$lib/utils/formatter';

/**
 * 15-minute cron (Vercel): probes Supabase and records one health_samples row
 * — the data behind the 24h/7d trend sparklines and uptime badges.
 *
 *   api_ping_ms      — baseline api.health_ping() round trip (network+gateway)
 *   query_latency_ms — full api.get_system_metrics() round trip (real work)
 *   storage_ok       — false when the metrics probe failed outright
 *
 * Also fires the storage capacity alerts (amber ≥80%, critical ≥95% of the
 * 100 GB limit) as deduped-per-day notifications to System Admins.
 * Secured via CRON_SECRET Bearer header.
 */
export const POST: RequestHandler = async ({ request }) => {
	const authHeader = request.headers.get('authorization');
	if (!env.CRON_SECRET || authHeader !== `Bearer ${env.CRON_SECRET}`) {
		throw error(401, 'Unauthorized');
	}

	const service = createServiceClient();

	// ── 1. Baseline ping ─────────────────────────────────────────────────────
	const pingStart = performance.now();
	let apiPingMs: number | null;
	try {
		const { error: pingError } = await service.schema('api').rpc('health_ping');
		apiPingMs = pingError ? null : Math.round(performance.now() - pingStart);
	} catch {
		apiPingMs = null;
	}

	// ── 2. Metrics probe ─────────────────────────────────────────────────────
	const metricsStart = performance.now();
	let queryLatencyMs: number | null = null;
	let activeConnections: number | null = null;
	let storageOk = true;
	let storageBytes: number | null = null;

	try {
		const { data, error: metricsError } = await service.schema('api').rpc('get_system_metrics');
		queryLatencyMs = Math.round(performance.now() - metricsStart);
		if (metricsError) {
			storageOk = false;
			queryLatencyMs = null;
		} else {
			const parsed = SystemMetricsSchema.safeParse(data);
			if (parsed.success) {
				activeConnections = parsed.data.active_connections;
				storageBytes = parsed.data.storage_size_bytes;
			}
		}
	} catch {
		storageOk = false;
	}

	// ── 3. Record the sample ─────────────────────────────────────────────────
	const { error: insertError } = await service.schema('api').rpc('record_health_sample', {
		p_query_latency_ms: queryLatencyMs,
		p_active_connections: activeConnections,
		p_api_ping_ms: apiPingMs,
		p_storage_ok: storageOk
	});
	if (insertError) {
		console.error('Failed to record health sample:', insertError);
	}

	// ── 4. Storage threshold alerts (deduped per UTC day) ────────────────────
	let alerted: 'warning' | 'critical' | null = null;
	if (storageBytes !== null) {
		const pct = storagePercent(storageBytes);
		const level = getStorageLevel(pct);

		if (level !== 'normal') {
			const title =
				level === 'critical'
					? `Storage critical: ${pct}% of 100 GB used`
					: `Storage warning: ${pct}% of 100 GB used`;

			const startOfToday = new Date();
			startOfToday.setUTCHours(0, 0, 0, 0);
			const { count: alreadySent } = await service
				.schema('api')
				.from('notifications')
				.select('id', { count: 'exact', head: true })
				.eq('title', title)
				.gte('created_at', startOfToday.toISOString());

			if ((alreadySent ?? 0) === 0) {
				const adminIds = await fetchSystemAdminIds(service);
				await insertNotificationBatch(service, adminIds, {
					actorId: null,
					title,
					message:
						level === 'critical'
							? `File storage is at ${formatBytes(storageBytes)} of ${formatBytes(STORAGE_LIMIT_BYTES)} (above the ${STORAGE_CRIT_PCT}% critical threshold). New uploads may start failing — purge archived files or upgrade the plan.`
							: `File storage is at ${formatBytes(storageBytes)} of ${formatBytes(STORAGE_LIMIT_BYTES)} (above the ${STORAGE_WARN_PCT}% warning threshold). Plan a cleanup or upgrade before capacity runs out.`,
					link: '/system/health'
				});
				alerted = level;
			}
		}
	}

	return json({
		success: true,
		sample: { queryLatencyMs, activeConnections, apiPingMs, storageOk },
		alerted
	});
};

/** Active System Admin user ids (service client — RLS bypassed). */
async function fetchSystemAdminIds(
	service: ReturnType<typeof createServiceClient>
): Promise<string[]> {
	const { data, error } = await service
		.schema('api')
		.from('user_profiles')
		.select('user_id')
		.eq('role', 'System Admin')
		.eq('is_active', true);
	if (error) {
		console.error('Failed to fetch System Admins:', error);
		return [];
	}
	return (data ?? []).map((row: { user_id: string }) => row.user_id);
}
