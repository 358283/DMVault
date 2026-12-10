import { CsvReportBuilder, type CsvCell } from '$lib/features/reports/csv/builder';
import type { AuditLog } from './types';

/**
 * Audit-trail CSV export.
 *
 * Pure, dependency-free serialization shared by the export endpoint (server)
 * and its tests. Kept in the audit-logs feature so the export shape lives next
 * to the type it serializes.
 */

/** Column order of the exported data table (header row). */
export const AUDIT_TRAIL_CSV_COLUMNS = [
	'Timestamp',
	'Event Category',
	'Severity',
	'Actor',
	'Actor Role',
	'Details',
	'IP Address',
	'Location',
	'Changes'
] as const;

export interface AuditTrailExportMeta {
	/** Human-readable generation timestamp (server-side, e.g. "9/17/2026, 3:04:11 PM"). */
	generatedAt: string;
	/** Summary of the active filters, or '' for the unfiltered view. */
	filterSummary: string;
	/** Rows written to the file. */
	rowCount: number;
	/** Rows that matched the filters (>= rowCount when truncated). */
	totalCount: number;
	/** True when more rows matched than `rowCount` captured. */
	truncated: boolean;
	/**
	 * actor_id -> display name from the trail vocabulary
	 * (`api.list_audit_actors`). Preferred over the profile embed because that
	 * embed resolves through `api.user_profiles` (`is_active = true`), which
	 * omits archived actors.
	 */
	actorNames?: Record<string, string>;
}

/** Actor display name from the joined profile, e.g. "Alice Smith". Pure. */
export function formatActor(profile: AuditLog['user_profiles']): string {
	if (!profile) return 'Unknown';
	const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
	return name || 'Unknown';
}

/**
 * Actor cell for one log row: the trail vocabulary wins (it covers archived
 * actors and email fallbacks), then the profile embed, then "Unknown" for a
 * NULL actor (system/automation rows). Pure.
 */
export function formatActorName(log: AuditLog, actorNames?: Record<string, string>): string {
	if (log.actor_id && actorNames?.[log.actor_id]) return actorNames[log.actor_id];
	return formatActor(log.user_profiles);
}

/** Actor role label from the joined profile, or '' when absent. Pure. */
export function formatActorRole(profile: AuditLog['user_profiles']): string {
	return profile?.role?.trim() ?? '';
}

/**
 * Flattens a `changes` diff into one cell: `Field: "old" → "new"` entries
 * joined by ` ; `. Strings are quoted, scalars printed raw, and non-scalars
 * JSON-encoded so nothing is lost. Pure.
 */
export function formatChanges(changes: AuditLog['changes']): string {
	if (!changes) return '';
	return Object.entries(changes)
		.map(([field, diff]) => `${field}: ${scalarize(diff.old)} → ${scalarize(diff.new)}`)
		.join(' ; ');
}

function scalarize(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'string') return `"${value}"`;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return JSON.stringify(value);
}

/**
 * Renders an ISO instant as a plain `YYYY-MM-DD` label for filter summaries.
 * Pure.
 */
function labelInstant(iso: string): string {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? iso : date.toISOString().slice(0, 10);
}

/**
 * Human-readable date-bound summary for chips + the export preamble:
 * `from 2026-09-01 to 2026-09-17`, `from …`, `until …`, or ''. Pure.
 */
export function describeDateRange(from: string, to: string): string {
	if (from && to) return `from ${labelInstant(from)} to ${labelInstant(to)}`;
	if (from) return `from ${labelInstant(from)}`;
	if (to) return `until ${labelInstant(to)}`;
	return '';
}

/** Human-readable filter summary for the preamble + audit entry. Pure. */
export function describeAuditFilters(opts: {
	search: string;
	severities: readonly string[];
	eventTypes: readonly string[];
	actors: readonly string[];
	from: string;
	to: string;
}): string {
	const parts: string[] = [];
	if (opts.search) parts.push(`search "${opts.search}"`);
	if (opts.severities.length > 0) parts.push(`severity ${opts.severities.join(' or ')}`);
	if (opts.eventTypes.length > 0) parts.push(`event "${opts.eventTypes.join('" or "')}"`);
	if (opts.actors.length > 0) parts.push(`actor ${opts.actors.join(', ')}`);
	const range = describeDateRange(opts.from, opts.to);
	if (range) parts.push(range);
	return parts.join(', ');
}

/** `dmvault-audit-trail-<YYYY-MM-DD>-<HHmmss>.csv` for a given moment. Pure. */
export function auditTrailFilename(date: Date): string {
	const pad = (value: number): string => String(value).padStart(2, '0');
	const stamp =
		`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
		`-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
	return `dmvault-audit-trail-${stamp}.csv`;
}

/**
 * Serializes the filtered audit trail to an RFC 4180 CSV string: a
 * reports-style preamble (title + provenance) followed by the data table, and
 * a trailing note when the export hit its row cap.
 */
export function buildAuditTrailCsv(logs: readonly AuditLog[], meta: AuditTrailExportMeta): string {
	const csv = new CsvReportBuilder();

	// Preamble: provenance before the machine-parseable table.
	csv.addRow(['Audit Trail Export']);
	csv.addRow(['Generated', meta.generatedAt]);
	csv.addRow(['Filters', meta.filterSummary || 'None (all events)']);
	csv.addRow(['Rows', `${meta.rowCount} of ${meta.totalCount}`]);
	csv.addBlank();

	// Data table: one row per event.
	csv.addRow([...AUDIT_TRAIL_CSV_COLUMNS]);
	for (const log of logs) {
		const cells: CsvCell[] = [
			log.timestamp,
			log.event_type,
			log.severity_level,
			formatActorName(log, meta.actorNames),
			formatActorRole(log.user_profiles),
			log.details,
			log.ip_address ?? '',
			log.ip_location ?? '',
			formatChanges(log.changes)
		];
		csv.addRow(cells);
	}

	if (meta.truncated) {
		csv.addBlank();
		csv.addRow([
			`Export truncated at ${meta.rowCount} of ${meta.totalCount} matching events. ` +
				'Narrow the filters to capture the remainder.'
		]);
	}

	return csv.serialize();
}
