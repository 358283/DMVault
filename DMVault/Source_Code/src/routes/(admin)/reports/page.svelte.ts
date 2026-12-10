import { goto } from '$app/navigation';
import { page } from '$app/state';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import type { ReportPreset } from '$lib/features/reports/presets';
import type { ReportRange, ReportType } from '$lib/features/reports/types';

/**
 * Page-local state for /reports. URL search params are the single source of
 * truth for report type + period - every change is a same-route goto() with
 * keepFocus/noScroll, so the page component never remounts and the previous
 * report stays rendered (dimmed) until the new payload arrives.
 */
export class ReportsPageState {
	/** Pushes updated params onto the URL; the server load re-runs the RPC. */
	updateParams(updates: Record<string, string | null>): void {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		for (const [key, value] of Object.entries(updates)) {
			if (value === null || value === '') params.delete(key);
			else params.set(key, value);
		}
		goto(`/reports?${params.toString()}`, { keepFocus: true, noScroll: true });
	}

	selectReport(report: ReportType): void {
		// The client report requires a client context - drop any stale client id
		// when switching back to the other (client-less) report types.
		this.updateParams(report === 'client' ? { report } : { report, client: null });
	}

	/**
	 * Applies a quick preset chip. `specific-month` needs a month key (defaults
	 * to the newest option); `custom` seeds its bounds from the currently
	 * resolved range so the calendar opens with the active period selected.
	 */
	selectPreset(preset: ReportPreset, ctx: { newestMonthKey: string; range: ReportRange }): void {
		if (preset === 'specific-month') {
			this.updateParams({ preset, month: ctx.newestMonthKey, from: null, to: null });
		} else if (preset === 'custom') {
			this.updateParams({ preset, from: ctx.range.from, to: ctx.range.to, month: null });
		} else {
			this.updateParams({ preset, month: null, from: null, to: null });
		}
	}

	/** Applies a client to the Client Report; null clears the selection. */
	selectClient(clientId: string | null): void {
		this.updateParams({ report: 'client', client: clientId });
	}

	selectMonth(monthKey: string): void {
		this.updateParams({ preset: 'specific-month', month: monthKey, from: null, to: null });
	}

	setCustomRange(from: string | null, to: string | null): void {
		this.updateParams({ preset: 'custom', from, to, month: null });
	}
}
