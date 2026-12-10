import type { HealthSample, LiveSample, TrendRange, VitalName } from './types';

/**
 * System Health pure helpers - storage thresholds, latency grading, sparkline
 * bucketing/geometry, uptime math, and statuspage mappings. No Svelte imports
 * so everything stays unit-testable.
 */

// ─── Storage capacity (100 GB limit, tiered alerts) ─────────────────────────

export const STORAGE_LIMIT_BYTES = 100 * 1024 ** 3; // 100 GiB
export const STORAGE_WARN_PCT = 80;
export const STORAGE_CRIT_PCT = 95;

export type StorageLevel = 'normal' | 'warning' | 'critical';

export function getStorageLevel(pct: number): StorageLevel {
	if (pct >= STORAGE_CRIT_PCT) return 'critical';
	if (pct >= STORAGE_WARN_PCT) return 'warning';
	return 'normal';
}

export function storagePercent(usedBytes: number, limitBytes = STORAGE_LIMIT_BYTES): number {
	if (usedBytes <= 0) return 0;
	return Math.min(100, Math.max(0.1, Number(((usedBytes / limitBytes) * 100).toFixed(1))));
}

// ─── Latency grading ─────────────────────────────────────────────────────────

export type LatencyLevel = 'excellent' | 'good' | 'fair' | 'slow';

export function getLatencyLevel(ms: number): { label: string; level: LatencyLevel } {
	if (ms < 50) return { label: 'Excellent', level: 'excellent' };
	if (ms < 150) return { label: 'Good', level: 'good' };
	if (ms < 300) return { label: 'Fair', level: 'fair' };
	return { label: 'Slow', level: 'slow' };
}

/** "842ms" → "842ms", "1240ms" → "1.24s". */
export function formatMs(ms: number | null): string {
	if (ms === null) return 'N/A';
	if (ms < 1000) return `${Math.round(ms)}ms`;
	return `${(ms / 1000).toFixed(2)}s`;
}

// ─── Sparkline bucketing + geometry ──────────────────────────────────────────

export interface SparkPoint {
	x: number;
	y: number;
}

/**
 * Collapses raw samples into `bucketCount` averaged buckets (nulls skipped;
 * all-null buckets become null so gaps render as breaks).
 */
export function bucketize(
	samples: readonly { t: number; value: number | null }[],
	bucketCount: number,
	windowStart: number,
	windowEnd: number
): (number | null)[] {
	if (bucketCount <= 0 || windowEnd <= windowStart) return [];
	const span = windowEnd - windowStart;
	const sums = new Array<number>(bucketCount).fill(0);
	const counts = new Array<number>(bucketCount).fill(0);

	for (const s of samples) {
		if (s.value === null) continue;
		const idx = Math.min(bucketCount - 1, Math.floor(((s.t - windowStart) / span) * bucketCount));
		if (idx < 0) continue;
		sums[idx] += s.value;
		counts[idx] += 1;
	}

	return sums.map((sum, i) => (counts[i] > 0 ? sum / counts[i] : null));
}

/** Maps bucketed values into SVG points; null buckets break the line. */
export function toSparkPoints(
	buckets: (number | null)[],
	width: number,
	height: number,
	pad = 2
): { points: SparkPoint[]; min: number | null; max: number | null; avg: number | null } {
	const values = buckets.filter((v): v is number => v !== null);
	if (values.length === 0) return { points: [], min: null, max: null, avg: null };

	const min = Math.min(...values);
	const max = Math.max(...values);
	const avg = values.reduce((a, b) => a + b, 0) / values.length;
	const range = max - min;
	const plotW = width - pad * 2;
	const plotH = height - pad * 2;

	const points = buckets.map((v, i) => ({
		// Null buckets are placed on the baseline; consumers split on nulls.
		x: pad + (buckets.length > 1 ? (i / (buckets.length - 1)) * plotW : plotW / 2),
		y:
			v === null
				? height - pad
				: pad + plotH - (range > 0 ? ((v - min) / range) * plotH : plotH / 2)
	}));

	return { points, min, max, avg };
}

/** Builds a polyline `points` string, breaking segments across null buckets. */
export function sparklinePath(buckets: (number | null)[], points: SparkPoint[]): string {
	const segments: string[] = [];
	let current: string[] = [];
	buckets.forEach((v, i) => {
		if (v === null) {
			if (current.length > 0) segments.push(current.join(' '));
			current = [];
		} else {
			current.push(`${points[i].x.toFixed(1)},${points[i].y.toFixed(1)}`);
		}
	});
	if (current.length > 0) segments.push(current.join(' '));
	return segments.join(' ');
}

// ─── Trend series assembly ───────────────────────────────────────────────────

export const TREND_BUCKETS: Record<TrendRange, number> = { '24h': 48, '7d': 56 };

export interface TrendSeriesInput {
	samples: HealthSample[];
	live: LiveSample[];
	range: TrendRange;
	now: number;
	pick: (s: HealthSample) => number | null;
	pickLive: (s: LiveSample) => number | null;
}

/** Bucketed series for one metric: cron samples + live poll overlay. */
export function buildTrendSeries(input: TrendSeriesInput): (number | null)[] {
	const windowMs = input.range === '24h' ? 24 * 3600_000 : 7 * 24 * 3600_000;
	const windowStart = input.now - windowMs;
	const combined = [
		...input.samples.map((s) => ({
			t: new Date(s.sampled_at).getTime(),
			value: input.pick(s)
		})),
		...input.live.map((s) => ({ t: s.t, value: input.pickLive(s) }))
	].filter((p) => p.t >= windowStart && !Number.isNaN(p.t));

	return bucketize(combined, TREND_BUCKETS[input.range], windowStart, input.now);
}

// ─── Uptime math ─────────────────────────────────────────────────────────────

/** % of successful samples; null when the window has no data. */
export function computeUptime(samples: readonly { storage_ok: boolean }[]): number | null {
	if (samples.length === 0) return null;
	const ok = samples.filter((s) => s.storage_ok).length;
	return Number(((ok / samples.length) * 100).toFixed(2));
}

// ─── Statuspage mappings ─────────────────────────────────────────────────────

export type StatusLevel = 'ok' | 'warn' | 'bad' | 'unknown';

export function indicatorLevel(indicator: string): StatusLevel {
	if (indicator === 'none') return 'ok';
	if (indicator === 'minor') return 'warn';
	if (indicator === 'major' || indicator === 'critical') return 'bad';
	return 'unknown';
}

export function componentStatusMeta(status: string): { label: string; level: StatusLevel } {
	switch (status) {
		case 'operational':
			return { label: 'Operational', level: 'ok' };
		case 'degraded_performance':
			return { label: 'Degraded', level: 'warn' };
		case 'partial_outage':
			return { label: 'Partial Outage', level: 'warn' };
		case 'major_outage':
			return { label: 'Major Outage', level: 'bad' };
		case 'under_maintenance':
			return { label: 'Maintenance', level: 'warn' };
		default:
			return { label: status.replace(/_/g, ' '), level: 'unknown' };
	}
}

export function incidentStatusLabel(status: string): string {
	return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// ─── Web vitals rating (web.dev thresholds) ──────────────────────────────────

export type VitalRating = 'good' | 'ni' | 'poor' | 'unknown';

const VITAL_THRESHOLDS: Record<VitalName, { good: number; poor: number }> = {
	CLS: { good: 0.1, poor: 0.25 },
	FCP: { good: 1800, poor: 3000 },
	LCP: { good: 2500, poor: 4000 },
	INP: { good: 200, poor: 500 },
	TTFB: { good: 800, poor: 1800 }
};

export function rateVital(name: VitalName, p75: number | null): VitalRating {
	if (p75 === null) return 'unknown';
	const t = VITAL_THRESHOLDS[name];
	if (p75 <= t.good) return 'good';
	if (p75 <= t.poor) return 'ni';
	return 'poor';
}

/** CLS is unitless; everything else renders as ms/s. */
export function formatVitalValue(name: VitalName, value: number | null): string {
	if (value === null) return 'N/A';
	if (name === 'CLS') return value.toFixed(2);
	return formatMs(value);
}
