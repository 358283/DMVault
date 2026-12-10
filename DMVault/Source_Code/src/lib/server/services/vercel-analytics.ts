import { env } from '$env/dynamic/private';
import {
	EMPTY_ANALYTICS,
	type AnalyticsBreakdownRow,
	type AnalyticsTrendPoint,
	type VitalMetric,
	type VitalName,
	type WebAnalyticsPayload
} from '$lib/features/system/types';

/**
 * Vercel REST API client for Web Analytics + Speed Insights.
 *
 * Requires env vars (documented in .env.example / the page's setup card):
 *   VERCEL_TOKEN       — Vercel access token (account settings → Tokens)
 *   VERCEL_PROJECT_ID  — prj_… (or the project name)
 *   VERCEL_TEAM_ID     — team_… (optional for personal accounts)
 *
 * Everything is best-effort: analytics being down must never break the health
 * page — failures surface as an in-card error state instead.
 */

const API_BASE = 'https://api.vercel.com';
const TIMEOUT_MS = 6000;
const VITAL_NAMES: VitalName[] = ['CLS', 'FCP', 'LCP', 'INP', 'TTFB'];

export function isAnalyticsConfigured(): boolean {
	return Boolean(env.VERCEL_TOKEN && env.VERCEL_PROJECT_ID);
}

function withTeam(params: Record<string, string>): URLSearchParams {
	const search = new URLSearchParams(params);
	if (env.VERCEL_TEAM_ID) search.set('teamId', env.VERCEL_TEAM_ID);
	return search;
}

async function vercelGet(path: string, params: Record<string, string>): Promise<unknown> {
	const controller = new AbortController();
	const id = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const res = await fetch(`${API_BASE}${path}?${withTeam(params).toString()}`, {
			headers: { Authorization: `Bearer ${env.VERCEL_TOKEN}` },
			signal: controller.signal
		});
		if (!res.ok) throw new Error(`Vercel API ${res.status}`);
		return await res.json();
	} finally {
		clearTimeout(id);
	}
}

// ─── Response normalization (the aggregate rows are dimension-keyed records) ─

function asNumber(value: unknown): number {
	const n = Number(value);
	return Number.isFinite(n) ? n : 0;
}

function dataRows(raw: unknown): Record<string, unknown>[] {
	if (!raw || typeof raw !== 'object') return [];
	const data = (raw as Record<string, unknown>).data;
	if (!Array.isArray(data)) return [];
	return data.filter(
		(row): row is Record<string, unknown> => row !== null && typeof row === 'object'
	);
}

/** Normalizes an aggregate-by-dimension response into display rows. */
function toBreakdownRows(raw: unknown, dimension: string): AnalyticsBreakdownRow[] {
	return dataRows(raw)
		.map((row) => ({
			key: String(row[dimension] ?? row.key ?? 'Direct / Unknown'),
			pageviews: asNumber(row.pageviews),
			visitors: asNumber(row.visitors)
		}))
		.sort((a, b) => b.pageviews - a.pageviews);
}

/** Normalizes an aggregate-by-day response into the visitors trend series. */
function toTrendPoints(raw: unknown): AnalyticsTrendPoint[] {
	return dataRows(raw)
		.map((row) => ({
			day: String(row.day ?? row.key ?? row.timestamp ?? ''),
			pageviews: asNumber(row.pageviews),
			visitors: asNumber(row.visitors)
		}))
		.filter((p) => p.day !== '')
		.sort((a, b) => a.day.localeCompare(b.day));
}

function toVitalMetric(raw: unknown): VitalMetric {
	const row = (raw ?? {}) as Record<string, unknown>;
	const num = (v: unknown): number | null => {
		const n = Number(v);
		return Number.isFinite(n) ? n : null;
	};
	return {
		p75: num(row.p75 ?? row.value),
		good: num(row.good),
		needsImprovement: num(row.needsImprovement ?? row.needs_improvement),
		poor: num(row.poor)
	};
}

/** Speed Insights: /v1/query/speed-insights returns { metrics: { CLS: {...} } }. */
function toVitals(raw: unknown): Partial<Record<VitalName, VitalMetric>> | null {
	if (!raw || typeof raw !== 'object') return null;
	const metrics = ((raw as Record<string, unknown>).metrics ??
		(raw as Record<string, unknown>).data) as Record<string, unknown> | undefined;
	if (!metrics || typeof metrics !== 'object') return null;

	const vitals: Partial<Record<VitalName, VitalMetric>> = {};
	for (const name of VITAL_NAMES) {
		if (metrics[name] !== undefined) vitals[name] = toVitalMetric(metrics[name]);
	}
	return Object.keys(vitals).length > 0 ? vitals : null;
}

// ─── Public fetchers ─────────────────────────────────────────────────────────

/** Last `windowDays` of Web Analytics: totals, trend, and the 5 breakdowns. */
export async function fetchWebAnalytics(windowDays = 7): Promise<WebAnalyticsPayload> {
	if (!isAnalyticsConfigured()) return { ...EMPTY_ANALYTICS };

	const projectId = env.VERCEL_PROJECT_ID as string;
	const since = new Date(Date.now() - windowDays * 24 * 3600_000).toISOString();
	const until = new Date().toISOString();
	const base = { projectId, since, until };

	try {
		const [countRaw, trendRaw, pagesRaw, referrersRaw, countriesRaw, devicesRaw, osRaw] =
			await Promise.all([
				vercelGet('/v1/query/web-analytics/visits/count', base),
				vercelGet('/v1/query/web-analytics/visits/aggregate', { ...base, by: 'day' }),
				vercelGet('/v1/query/web-analytics/visits/aggregate', {
					...base,
					by: 'requestPath',
					limit: '8'
				}),
				vercelGet('/v1/query/web-analytics/visits/aggregate', {
					...base,
					by: 'referrerHostname',
					limit: '8'
				}),
				vercelGet('/v1/query/web-analytics/visits/aggregate', {
					...base,
					by: 'country',
					limit: '8'
				}),
				vercelGet('/v1/query/web-analytics/visits/aggregate', {
					...base,
					by: 'deviceType',
					limit: '5'
				}),
				vercelGet('/v1/query/web-analytics/visits/aggregate', {
					...base,
					by: 'osName',
					limit: '6'
				})
			]);

		const countData = (countRaw as Record<string, unknown>)?.data as
			Record<string, unknown> | undefined;

		return {
			...EMPTY_ANALYTICS,
			configured: true,
			windowDays,
			visitors: countData ? asNumber(countData.visitors) : null,
			pageviews: countData ? asNumber(countData.pageviews) : null,
			trend: toTrendPoints(trendRaw),
			pages: toBreakdownRows(pagesRaw, 'requestPath'),
			referrers: toBreakdownRows(referrersRaw, 'referrerHostname'),
			countries: toBreakdownRows(countriesRaw, 'country'),
			devices: toBreakdownRows(devicesRaw, 'deviceType'),
			operatingSystems: toBreakdownRows(osRaw, 'osName'),
			vitals: null
		};
	} catch (err) {
		return {
			...EMPTY_ANALYTICS,
			configured: true,
			error: err instanceof Error ? err.message : 'Failed to load Vercel Analytics'
		};
	}
}

/** Speed Insights web vitals (p75 + good/NI/poor distribution) for the window. */
export async function fetchSpeedVitals(
	windowDays = 7
): Promise<Partial<Record<VitalName, VitalMetric>> | null> {
	if (!isAnalyticsConfigured()) return null;

	const from = new Date(Date.now() - windowDays * 24 * 3600_000).toISOString();
	const to = new Date().toISOString();

	try {
		const raw = await vercelGet('/v1/query/speed-insights', {
			projectId: env.VERCEL_PROJECT_ID as string,
			from,
			to,
			metrics: VITAL_NAMES.join(',')
		});
		return toVitals(raw);
	} catch {
		// Speed Insights may not be enabled on the project — degrade silently;
		// the UI renders an unobtrusive "not available" state.
		return null;
	}
}
