import type { ReportRange } from './types';

// ── Date range presets ──────────────────────────────────────────
// All math is done in UTC so the server (and deep links) resolve the same
// range regardless of the viewer's timezone.

export const REPORT_PRESETS = [
	'this-month',
	'last-month',
	'this-quarter',
	'ytd',
	'last-30',
	'last-90',
	'specific-month',
	'custom'
] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

export const REPORT_PRESET_LABELS: Record<ReportPreset, string> = {
	'this-month': 'This Month',
	'last-month': 'Last Month',
	'this-quarter': 'This Quarter',
	ytd: 'Year-to-Date',
	'last-30': 'Last 30 Days',
	'last-90': 'Last 90 Days',
	'specific-month': 'Specific Month',
	custom: 'Custom Range'
};

/** Presets whose range is always exactly one calendar month. */
const MONTH_PRESETS: readonly ReportPreset[] = ['this-month', 'last-month', 'specific-month'];

/** Date → `YYYY-MM-DD` (UTC). */
export function toIsoDate(d: Date): string {
	return d.toISOString().slice(0, 10);
}

function monthStartUtc(year: number, monthIndex: number): Date {
	return new Date(Date.UTC(year, monthIndex, 1));
}

function monthEndUtc(year: number, monthIndex: number): Date {
	return new Date(Date.UTC(year, monthIndex + 1, 0));
}

/**
 * Resolves a preset to an inclusive UTC date range.
 * `specific-month` requires `opts.monthKey` ('YYYY-MM'); `custom` requires
 * explicit `opts.from`/`opts.to` (swapped into order when inverted).
 * Returns null when required inputs are missing/invalid.
 */
export function getPresetRange(
	preset: ReportPreset,
	today: Date,
	opts: { monthKey?: string | null; from?: string | null; to?: string | null } = {}
): ReportRange | null {
	const y = today.getUTCFullYear();
	const m = today.getUTCMonth();

	switch (preset) {
		case 'this-month':
			return { from: toIsoDate(monthStartUtc(y, m)), to: toIsoDate(monthEndUtc(y, m)) };
		case 'last-month':
			return { from: toIsoDate(monthStartUtc(y, m - 1)), to: toIsoDate(monthEndUtc(y, m - 1)) };
		case 'this-quarter': {
			const qStart = Math.floor(m / 3) * 3;
			return {
				from: toIsoDate(monthStartUtc(y, qStart)),
				to: toIsoDate(monthEndUtc(y, qStart + 2))
			};
		}
		case 'ytd':
			return { from: `${y}-01-01`, to: toIsoDate(today) };
		case 'last-30': {
			const from = new Date(today);
			from.setUTCDate(from.getUTCDate() - 29);
			return { from: toIsoDate(from), to: toIsoDate(today) };
		}
		case 'last-90': {
			const from = new Date(today);
			from.setUTCDate(from.getUTCDate() - 89);
			return { from: toIsoDate(from), to: toIsoDate(today) };
		}
		case 'specific-month': {
			const match = /^(\d{4})-(\d{2})$/.exec(opts.monthKey ?? '');
			if (!match) return null;
			const yy = Number(match[1]);
			const mm = Number(match[2]) - 1;
			if (mm < 0 || mm > 11) return null;
			return { from: toIsoDate(monthStartUtc(yy, mm)), to: toIsoDate(monthEndUtc(yy, mm)) };
		}
		case 'custom': {
			if (!opts.from || !opts.to) return null;
			return opts.from <= opts.to
				? { from: opts.from, to: opts.to }
				: { from: opts.to, to: opts.from };
		}
	}
}

/** "August 2026" for month presets; "Aug 1, 2026 – Aug 31, 2026" otherwise. */
export function formatPeriodLabel(range: ReportRange, preset: ReportPreset): string {
	if (MONTH_PRESETS.includes(preset)) {
		return new Date(`${range.from}T00:00:00Z`).toLocaleDateString('en-US', {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		});
	}
	const fmt = (iso: string) =>
		new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		});
	return `${fmt(range.from)} – ${fmt(range.to)}`;
}

/** Trend bucket key '2026-08-01' → "Aug 2026". */
export function formatTrendMonth(monthKey: string): string {
	return new Date(`${monthKey}T00:00:00Z`).toLocaleDateString('en-US', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

/** True when the range spans exactly one calendar month. */
export function isCalendarMonthRange(range: ReportRange): boolean {
	const from = new Date(`${range.from}T00:00:00Z`);
	const to = new Date(`${range.to}T00:00:00Z`);
	if (from.getUTCDate() !== 1) return false;
	if (to.getUTCFullYear() !== from.getUTCFullYear() || to.getUTCMonth() !== from.getUTCMonth()) {
		return false;
	}
	return (
		to.getUTCDate() ===
		new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)).getUTCDate()
	);
}

/** Comparison caption for delta badges. */
export function comparisonLabel(range: ReportRange): string {
	return isCalendarMonthRange(range) ? 'vs previous month' : 'vs previous period';
}

/**
 * Options for the Specific Month picker - the most recent `count` calendar
 * months, newest first, as 'YYYY-MM' keys with "August 2026" labels.
 */
export function listRecentMonthKeys(today: Date, count = 24): { value: string; label: string }[] {
	const out: { value: string; label: string }[] = [];
	for (let i = 0; i < count; i++) {
		const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
		out.push({
			value: toIsoDate(d).slice(0, 7),
			label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
		});
	}
	return out;
}
