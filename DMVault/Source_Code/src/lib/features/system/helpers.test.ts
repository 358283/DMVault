import { describe, it, expect } from 'vitest';
import {
	STORAGE_LIMIT_BYTES,
	STORAGE_WARN_PCT,
	STORAGE_CRIT_PCT,
	getStorageLevel,
	storagePercent,
	getLatencyLevel,
	formatMs,
	bucketize,
	toSparkPoints,
	sparklinePath,
	buildTrendSeries,
	computeUptime,
	indicatorLevel,
	componentStatusMeta,
	incidentStatusLabel,
	rateVital,
	formatVitalValue,
	TREND_BUCKETS
} from './helpers';
import type { HealthSample } from './types';

// ─── Storage thresholds ──────────────────────────────────────────────────────

describe('storage thresholds', () => {
	it('is 100 GiB with 80/95 tiers', () => {
		expect(STORAGE_LIMIT_BYTES).toBe(100 * 1024 ** 3);
		expect(STORAGE_WARN_PCT).toBe(80);
		expect(STORAGE_CRIT_PCT).toBe(95);
	});

	it('maps percentages to levels', () => {
		expect(getStorageLevel(0)).toBe('normal');
		expect(getStorageLevel(79.9)).toBe('normal');
		expect(getStorageLevel(80)).toBe('warning');
		expect(getStorageLevel(94.9)).toBe('warning');
		expect(getStorageLevel(95)).toBe('critical');
		expect(getStorageLevel(100)).toBe('critical');
	});

	it('computes utilization percent with a 0.1 floor and 100 cap', () => {
		expect(storagePercent(0)).toBe(0);
		expect(storagePercent(-5)).toBe(0);
		expect(storagePercent(50 * 1024 ** 3)).toBe(50);
		expect(storagePercent(80 * 1024 ** 3)).toBe(80);
		expect(storagePercent(1)).toBe(0.1); // tiny usage still renders a sliver
		expect(storagePercent(200 * 1024 ** 3)).toBe(100); // over-limit clamps
	});
});

// ─── Latency grading ─────────────────────────────────────────────────────────

describe('latency grading', () => {
	it('grades by the 50/150/300ms bands', () => {
		expect(getLatencyLevel(12).level).toBe('excellent');
		expect(getLatencyLevel(50).level).toBe('good');
		expect(getLatencyLevel(149).level).toBe('good');
		expect(getLatencyLevel(150).level).toBe('fair');
		expect(getLatencyLevel(300).level).toBe('slow');
	});

	it('formats ms and seconds', () => {
		expect(formatMs(null)).toBe('N/A');
		expect(formatMs(842)).toBe('842ms');
		expect(formatMs(1240)).toBe('1.24s');
	});
});

// ─── Sparkline bucketing + geometry ──────────────────────────────────────────

describe('bucketize', () => {
	const start = 1_000_000;
	const end = start + 100_000;

	it('averages samples into time buckets', () => {
		const samples = [
			{ t: start + 5_000, value: 10 },
			{ t: start + 8_000, value: 20 }, // same bucket as above (bucket 0 of 10)
			{ t: start + 55_000, value: 100 }
		];
		const buckets = bucketize(samples, 10, start, end);
		expect(buckets).toHaveLength(10);
		expect(buckets[0]).toBe(15); // (10+20)/2
		expect(buckets[5]).toBe(100);
		expect(buckets[9]).toBeNull(); // no samples → gap
	});

	it('skips null values and clamps out-of-range timestamps', () => {
		const samples = [
			{ t: start - 50_000, value: 5 }, // before window → dropped
			{ t: start + 99_999, value: 7 },
			{ t: start + 10_000, value: null }
		];
		const buckets = bucketize(samples, 10, start, end);
		expect(buckets[9]).toBe(7);
		expect(buckets[1]).toBeNull();
	});

	it('returns [] for degenerate windows', () => {
		expect(bucketize([], 10, end, start)).toEqual([]);
		expect(bucketize([], 0, start, end)).toEqual([]);
	});
});

describe('toSparkPoints + sparklinePath', () => {
	it('maps min→bottom, max→top and computes stats', () => {
		const { points, min, max, avg } = toSparkPoints([10, 20, 30], 100, 40, 2);
		expect(min).toBe(10);
		expect(max).toBe(30);
		expect(avg).toBe(20);
		expect(points[0].y).toBe(38); // height - pad (min at baseline)
		expect(points[2].y).toBe(2); // max at top pad
	});

	it('handles flat series without divide-by-zero', () => {
		const { points, min, max } = toSparkPoints([5, 5, 5], 100, 40, 2);
		expect(min).toBe(5);
		expect(max).toBe(5);
		expect(points.every((p) => p.y === points[0].y)).toBe(true);
	});

	it('returns null stats for empty series', () => {
		const { points, min, max, avg } = toSparkPoints([null, null], 100, 40, 2);
		expect(points).toHaveLength(0);
		expect(min).toBeNull();
		expect(max).toBeNull();
		expect(avg).toBeNull();
	});

	it('breaks the polyline across null buckets', () => {
		const buckets: (number | null)[] = [1, null, 3, 4];
		const { points } = toSparkPoints(buckets, 100, 40, 2);
		const path = sparklinePath(buckets, points);
		const segments = path.split(' ');
		// Two segments: [1] and [3,4] — the null splits them.
		expect(segments).toHaveLength(3);
		expect(segments[1]).toContain(',');
	});
});

// ─── Trend series assembly ───────────────────────────────────────────────────

describe('buildTrendSeries', () => {
	const now = 1_800_000_000_000;

	function sample(ageMs: number, latency: number | null): HealthSample {
		return {
			sampled_at: new Date(now - ageMs).toISOString(),
			query_latency_ms: latency,
			active_connections: null,
			api_ping_ms: null,
			storage_ok: true
		};
	}

	it('merges cron samples with the live overlay inside the window', () => {
		const series = buildTrendSeries({
			samples: [sample(3600_000, 40), sample(1800_000, 60)],
			live: [{ t: now - 60_000, queryLatencyMs: 90, activeConnections: null, apiPingMs: null }],
			range: '24h',
			now,
			pick: (s) => s.query_latency_ms,
			pickLive: (s) => s.queryLatencyMs
		});
		expect(series).toHaveLength(TREND_BUCKETS['24h']);
		expect(series.some((v) => v !== null)).toBe(true);
		// The live point shares the final 30-min bucket with the 30-min-old
		// sample — the bucket renders their average.
		expect(series[series.length - 1]).toBe(75);
	});

	it('drops samples outside the requested window', () => {
		const series = buildTrendSeries({
			samples: [sample(2 * 24 * 3600_000, 40)], // 2 days old
			live: [],
			range: '24h',
			now,
			pick: (s) => s.query_latency_ms,
			pickLive: () => null
		});
		expect(series.every((v) => v === null)).toBe(true);
	});
});

// ─── Uptime ──────────────────────────────────────────────────────────────────

describe('computeUptime', () => {
	it('is null with no samples', () => {
		expect(computeUptime([])).toBeNull();
	});

	it('computes the success share', () => {
		expect(computeUptime([{ storage_ok: true }, { storage_ok: true }, { storage_ok: false }])).toBe(
			66.67
		);
		expect(computeUptime([{ storage_ok: true }])).toBe(100);
	});
});

// ─── Statuspage mappings ─────────────────────────────────────────────────────

describe('statuspage mappings', () => {
	it('maps indicators to levels', () => {
		expect(indicatorLevel('none')).toBe('ok');
		expect(indicatorLevel('minor')).toBe('warn');
		expect(indicatorLevel('major')).toBe('bad');
		expect(indicatorLevel('critical')).toBe('bad');
		expect(indicatorLevel('maintenance')).toBe('unknown');
	});

	it('maps component statuses to labels + levels', () => {
		expect(componentStatusMeta('operational')).toEqual({ label: 'Operational', level: 'ok' });
		expect(componentStatusMeta('partial_outage').level).toBe('warn');
		expect(componentStatusMeta('major_outage').level).toBe('bad');
		expect(componentStatusMeta('weird_new_status').label).toBe('weird new status');
	});

	it('title-cases incident statuses', () => {
		expect(incidentStatusLabel('postmortem')).toBe('Postmortem');
		expect(incidentStatusLabel('under_investigation')).toBe('Under Investigation');
	});
});

// ─── Web vitals ──────────────────────────────────────────────────────────────

describe('web vitals', () => {
	it('rates against web.dev thresholds', () => {
		expect(rateVital('LCP', 2000)).toBe('good');
		expect(rateVital('LCP', 3000)).toBe('ni');
		expect(rateVital('LCP', 5000)).toBe('poor');
		expect(rateVital('CLS', 0.05)).toBe('good');
		expect(rateVital('INP', 600)).toBe('poor');
		expect(rateVital('TTFB', null)).toBe('unknown');
	});

	it('formats CLS unitless and others as time', () => {
		expect(formatVitalValue('CLS', 0.08)).toBe('0.08');
		expect(formatVitalValue('LCP', 2400)).toBe('2.40s');
		expect(formatVitalValue('FCP', null)).toBe('N/A');
	});
});
