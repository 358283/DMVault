import { z } from 'zod';

/**
 * System Health module types - zod schemas mirroring the api.get_system_metrics()
 * and api.get_health_trends() payloads, plus the Atlassian Statuspage and
 * Vercel Analytics shapes the /system/health page renders.
 */

// ─── DB RPC payloads ─────────────────────────────────────────────────────────

export const SystemMetricsSchema = z.object({
	db_size_bytes: z.number(),
	active_connections: z.number(),
	cache_hit_ratio: z.number(),
	storage_size_bytes: z.number(),
	total_files_count: z.number()
});
export type SystemMetrics = z.infer<typeof SystemMetricsSchema>;

export const HealthSampleSchema = z.object({
	sampled_at: z.string(),
	query_latency_ms: z.number().nullable(),
	active_connections: z.number().nullable(),
	api_ping_ms: z.number().nullable(),
	storage_ok: z.boolean()
});
export type HealthSample = z.infer<typeof HealthSampleSchema>;

export const HealthTrendsSchema = z.object({
	hours24: z.array(HealthSampleSchema),
	days7: z.array(HealthSampleSchema)
});
export type HealthTrends = z.infer<typeof HealthTrendsSchema>;

export type DatabaseStatus = 'online' | 'degraded' | 'offline';

export interface DatabaseHealth {
	status: DatabaseStatus;
	/** Server → Supabase round-trip for the metrics RPC itself. */
	latencyMs: number;
	metrics: SystemMetrics | null;
	error: string | null;
}

// ─── Atlassian Statuspage (Vercel & Supabase) ────────────────────────────────

export const StatusComponentSchema = z.object({
	id: z.string(),
	name: z.string(),
	status: z.string()
});
export type StatusComponent = z.infer<typeof StatusComponentSchema>;

export const StatusIncidentSchema = z.object({
	id: z.string(),
	name: z.string(),
	status: z.string(),
	impact: z.string(),
	created_at: z.string(),
	resolved_at: z.string().nullable()
});
export type StatusIncident = z.infer<typeof StatusIncidentSchema>;

export interface PlatformStatus {
	platform: 'vercel' | 'supabase';
	status: string;
	indicator: string;
	components: StatusComponent[];
	incidents: StatusIncident[];
	/** Successful health samples ÷ total samples in the window (0-100). */
	uptime24h: number | null;
	uptime7d: number | null;
	reachable: boolean;
}

// ─── Vercel Web Analytics + Speed Insights ───────────────────────────────────

export interface AnalyticsTrendPoint {
	day: string;
	pageviews: number;
	visitors: number;
}

export interface AnalyticsBreakdownRow {
	key: string;
	pageviews: number;
	visitors: number;
}

export interface VitalMetric {
	p75: number | null;
	good: number | null;
	needsImprovement: number | null;
	poor: number | null;
}

export type VitalName = 'CLS' | 'FCP' | 'LCP' | 'INP' | 'TTFB';

export interface WebAnalyticsPayload {
	/** False when VERCEL_TOKEN / VERCEL_PROJECT_ID are not set. */
	configured: boolean;
	error: string | null;
	windowDays: number;
	visitors: number | null;
	pageviews: number | null;
	trend: AnalyticsTrendPoint[];
	pages: AnalyticsBreakdownRow[];
	referrers: AnalyticsBreakdownRow[];
	countries: AnalyticsBreakdownRow[];
	devices: AnalyticsBreakdownRow[];
	operatingSystems: AnalyticsBreakdownRow[];
	vitals: Partial<Record<VitalName, VitalMetric>> | null;
}

export const EMPTY_ANALYTICS: WebAnalyticsPayload = {
	configured: false,
	error: null,
	windowDays: 7,
	visitors: null,
	pageviews: null,
	trend: [],
	pages: [],
	referrers: [],
	countries: [],
	devices: [],
	operatingSystems: [],
	vitals: null
};

// ─── Page-level aggregate ────────────────────────────────────────────────────

export interface SystemHealthPayload {
	checkedAt: string;
	database: DatabaseHealth;
	trends: HealthTrends;
	platforms: {
		vercel: PlatformStatus;
		supabase: PlatformStatus;
	};
}

// ─── Live polling (client overlay) ───────────────────────────────────────────

/** One in-browser data point appended by the auto-poll loop. */
export interface LiveSample {
	t: number;
	queryLatencyMs: number | null;
	activeConnections: number | null;
	/** Browser → /api/ping round-trip (null on manual refreshes). */
	apiPingMs: number | null;
}

export type TrendRange = '24h' | '7d';

export const POLL_INTERVALS = [
	{ value: 15000, label: '15s' },
	{ value: 30000, label: '30s' },
	{ value: 60000, label: '60s' }
] as const;
