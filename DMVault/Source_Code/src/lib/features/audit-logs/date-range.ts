/**
 * Date filtering for the audit trail.
 *
 * `audit_logs.timestamp` is a `timestamptz` and every row is rendered in the
 * viewer's LOCAL timezone (see `$lib/utils/formatter`). The date filter
 * therefore anchors on local day boundaries and sends half-open instants
 * `[from, to)` — so the filtered rows agree with the times an auditor reads
 * in each row, instead of drifting by a day for UTC+8 viewers near midnight.
 *
 * Pure and dependency-free so it is unit-testable in the node test project.
 */

export interface AuditDateRange {
	/** Inclusive local day, `YYYY-MM-DD`, or null when unbounded. */
	from: string | null;
	/** Inclusive local day, `YYYY-MM-DD`, or null when unbounded. */
	to: string | null;
}

/** Local calendar day as `YYYY-MM-DD`. Pure. */
export function toLocalISODate(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/** Parses `YYYY-MM-DD` into numeric parts, or null when malformed. Pure. */
export function parseISODate(value: string | null | undefined): {
	year: number;
	month: number;
	day: number;
} | null {
	if (!value) return null;
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	return { year, month, day };
}

/** Local start-of-day instant for a `YYYY-MM-DD` day, as an ISO string. Pure. */
export function startOfLocalDay(isoDate: string | null): string | null {
	const parts = parseISODate(isoDate);
	if (!parts) return null;
	const date = new Date(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Exclusive end bound for a day: the next local midnight, as an ISO string. Pure. */
export function endOfLocalDay(isoDate: string | null): string | null {
	const parts = parseISODate(isoDate);
	if (!parts) return null;
	const date = new Date(parts.year, parts.month - 1, parts.day + 1, 0, 0, 0, 0);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Converts a local-day range into the `from`/`to` URL instants. Pure. */
export function toInstantParams(range: AuditDateRange): {
	from: string | null;
	to: string | null;
} {
	return {
		from: startOfLocalDay(range.from),
		to: endOfLocalDay(range.to)
	};
}

/** True when neither bound is set. Pure. */
export function isEmptyRange(range: AuditDateRange): boolean {
	return !range.from && !range.to;
}

export const AUDIT_DATE_PRESETS = [
	{ key: 'today', label: 'Today', back: 0 },
	{ key: '7d', label: 'Last 7 days', back: 6 },
	{ key: '30d', label: 'Last 30 days', back: 29 }
] as const;

export type AuditDatePresetKey = (typeof AUDIT_DATE_PRESETS)[number]['key'];

/** Resolves a quick preset into a local-day range anchored on `now`. Pure. */
export function resolveDatePreset(key: AuditDatePresetKey, now: Date): AuditDateRange {
	const preset = AUDIT_DATE_PRESETS.find((item) => item.key === key);
	if (!preset) return { from: null, to: null };
	const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - preset.back);
	return { from: toLocalISODate(start), to: toLocalISODate(now) };
}

/** True when the instants match the given preset's local-day range. Pure. */
export function matchesDatePreset(
	key: AuditDatePresetKey,
	from: string,
	to: string,
	now: Date
): boolean {
	const expected = toInstantParams(resolveDatePreset(key, now));
	return expected.from === from && expected.to === to;
}

/**
 * Human label for the active date filter, inclusive of the last day: the
 * `to` instant is exclusive (next midnight), so it is rendered as the moment
 * just before it. `format` is injected so this stays pure. Pure.
 */
export function describeLocalRange(
	from: string,
	to: string,
	format: (iso: string) => string
): string {
	const fromLabel = from ? format(from) : '';
	const toLabel = to ? format(new Date(Date.parse(to) - 1).toISOString()) : '';
	if (fromLabel && toLabel) return `${fromLabel} – ${toLabel}`;
	if (fromLabel) return `from ${fromLabel}`;
	if (toLabel) return `until ${toLabel}`;
	return '';
}
