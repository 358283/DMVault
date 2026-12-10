import type { SupabaseClient } from '@supabase/supabase-js';
import {
	HealthTrendsSchema,
	SystemMetricsSchema,
	type DatabaseHealth,
	type HealthTrends,
	type PlatformStatus,
	type SystemHealthPayload
} from '$lib/features/system/types';
import { computeUptime } from '$lib/features/system/helpers';
import { fetchPlatformStatus } from '$lib/server/services/statuspage';

/**
 * Assembles the /system/health payload: instantaneous DB metrics (timed, for
 * the latency readout), 24h/7d trend samples, and both platform status pages.
 * Every leg is independently fault-tolerant — a Supabase outage or an
 * unreachable status page degrades one card, never the whole page.
 */

const EMPTY_TRENDS: HealthTrends = { hours24: [], days7: [] };

async function fetchDatabaseHealth(supabase: SupabaseClient): Promise<DatabaseHealth> {
	const start = performance.now();
	try {
		const { data, error } = await supabase.schema('api').rpc('get_system_metrics');
		const latencyMs = Math.round(performance.now() - start);

		if (error) {
			// Fallback: metrics RPC failed — at least probe connectivity so the
			// page can distinguish "degraded" (reachable, metrics broken) from
			// "offline" (nothing answers).
			const { error: pingError } = await supabase.schema('api').rpc('health_ping');
			return {
				status: pingError ? 'offline' : 'degraded',
				latencyMs,
				metrics: null,
				error: error.message
			};
		}

		const parsed = SystemMetricsSchema.safeParse(data);
		if (!parsed.success) {
			return {
				status: 'degraded',
				latencyMs,
				metrics: null,
				error: 'Unexpected metrics payload shape'
			};
		}

		return { status: 'online', latencyMs, metrics: parsed.data, error: null };
	} catch (err) {
		return {
			status: 'offline',
			latencyMs: Math.round(performance.now() - start),
			metrics: null,
			error: err instanceof Error ? err.message : 'Failed to connect to database'
		};
	}
}

async function fetchTrends(supabase: SupabaseClient): Promise<HealthTrends> {
	try {
		const { data, error } = await supabase.schema('api').rpc('get_health_trends');
		if (error) return EMPTY_TRENDS;
		const parsed = HealthTrendsSchema.safeParse(data);
		return parsed.success ? parsed.data : EMPTY_TRENDS;
	} catch {
		return EMPTY_TRENDS;
	}
}

export async function fetchSystemHealth(supabase: SupabaseClient): Promise<SystemHealthPayload> {
	const [database, trends, vercelStatus, supabaseStatus] = await Promise.all([
		fetchDatabaseHealth(supabase),
		fetchTrends(supabase),
		fetchPlatformStatus('vercel'),
		fetchPlatformStatus('supabase')
	]);

	const uptime24h = computeUptime(trends.hours24);
	const uptime7d = computeUptime(trends.days7);

	const platforms: SystemHealthPayload['platforms'] = {
		vercel: { platform: 'vercel', ...vercelStatus, uptime24h, uptime7d },
		supabase: { platform: 'supabase', ...supabaseStatus, uptime24h, uptime7d }
	};

	return {
		checkedAt: new Date().toISOString(),
		database,
		trends,
		platforms
	};
}

export type { PlatformStatus };
