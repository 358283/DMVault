import { invalidate } from '$app/navigation';
import { browser } from '$app/environment';
import type { LiveSample, TrendRange } from '$lib/features/system/types';

/**
 * SystemHealthPageState - drives the live auto-poll loop for /system/health.
 *
 * A 1-second ticker advances the countdown bar; when the deadline is reached
 * (and auto-poll is on) it revalidates the page load and appends a live
 * sample (server latency + connections from the fresh payload, browser →
 * /api/ping RTT measured alongside) that the trend sparklines overlay on top
 * of the 15-minute cron samples.
 */
export class SystemHealthPageState {
	autoPoll = $state(true);
	intervalMs = $state<number>(30000);
	isRefreshing = $state(false);
	lastRefreshedAt = $state<number | null>(null);
	lastRefreshedLabel = $state('N/A');
	/** 0 → 1 progress toward the next scheduled refresh (drives the bar). */
	progress = $state(0);
	trendRange = $state<TrendRange>('24h');
	liveSamples = $state<LiveSample[]>([]);
	/** Latest browser → /api/ping RTT; consumed by the next data ingest. */
	private pendingPingMs: number | null = null;
	private lastIngestKey: string | null = null;

	private ticker: ReturnType<typeof setInterval> | null = null;
	private deadline = 0;

	/** Starts the countdown ticker. Returns the cleanup for $effect. */
	start(): () => void {
		this.resetDeadline();
		this.ticker = setInterval(() => this.tick(), 1000);
		return () => this.stop();
	}

	stop(): void {
		if (this.ticker) clearInterval(this.ticker);
		this.ticker = null;
	}

	/** Manual refresh button - same path as a scheduled tick, minus the ping. */
	async refreshNow(): Promise<void> {
		await this.runRefresh(false);
	}

	setIntervalMs(ms: number): void {
		this.intervalMs = ms;
		this.resetDeadline();
	}

	setAutoPoll(on: boolean): void {
		this.autoPoll = on;
		this.resetDeadline();
	}

	/**
	 * Ingests a fresh server payload (deduped by checkedAt). Called from the
	 * page's $effect whenever `data.health.checkedAt` changes.
	 */
	ingest(checkedAt: string, queryLatencyMs: number | null, activeConnections: number | null): void {
		if (this.lastIngestKey === checkedAt) return;
		this.lastIngestKey = checkedAt;

		const t = Date.parse(checkedAt);
		this.lastRefreshedAt = Number.isNaN(t) ? Date.now() : t;
		this.lastRefreshedLabel = formatTimeOfDay(this.lastRefreshedAt);

		const sample: LiveSample = {
			t: this.lastRefreshedAt,
			queryLatencyMs,
			activeConnections,
			apiPingMs: this.pendingPingMs
		};
		this.pendingPingMs = null;

		// Keep ~3 hours of live overlay points; older ones are already covered
		// by the 15-minute cron samples.
		const cutoff = Date.now() - 3 * 3600_000;
		this.liveSamples = [...this.liveSamples.filter((s) => s.t >= cutoff), sample];
	}

	private resetDeadline(): void {
		this.deadline = Date.now() + this.intervalMs;
		this.progress = 0;
	}

	private async tick(): Promise<void> {
		if (!this.autoPoll || this.isRefreshing) {
			// Paused: hold the bar where it is.
			return;
		}
		const remaining = this.deadline - Date.now();
		if (remaining > 0) {
			this.progress = Math.min(1, 1 - remaining / this.intervalMs);
			return;
		}
		await this.runRefresh(true);
	}

	private async runRefresh(withPing: boolean): Promise<void> {
		if (this.isRefreshing) return;
		this.isRefreshing = true;
		try {
			// Ping first: `ingest` (fired by the data-change $effect during
			// invalidate) must already find the RTT waiting in pendingPingMs.
			this.pendingPingMs = withPing && browser ? await measureClientPing() : null;
			await invalidate('app:system-health');
		} finally {
			this.isRefreshing = false;
			this.resetDeadline();
		}
	}
}

function formatTimeOfDay(epochMs: number): string {
	return new Date(epochMs).toLocaleTimeString('en-US', {
		hour: 'numeric',
		minute: '2-digit',
		second: '2-digit',
		hour12: true
	});
}

/** Browser → SvelteKit edge round-trip (the old ping test, one request). */
async function measureClientPing(): Promise<number | null> {
	try {
		const start = performance.now();
		const res = await fetch('/api/ping', { cache: 'no-store' });
		if (!res.ok) return null;
		return Math.round(performance.now() - start);
	} catch {
		return null;
	}
}
