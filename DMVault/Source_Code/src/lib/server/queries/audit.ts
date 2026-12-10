import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
	AuditLogSchema,
	AuditLogSeveritySchema,
	AUDIT_ACTOR_SYSTEM,
	DEFAULT_AUDIT_SORTS,
	parseAuditSorts,
	parseMulti,
	type AuditLog,
	type AuditLogActorOption,
	type AuditLogEventTypeOption,
	type AuditLogQueryOptions,
	type AuditLogSeverity
} from '$lib/features/audit-logs/types';
import { formatSupabaseError, withTransportRetry } from '$lib/server/supabase/transport';

export const DEFAULT_AUDIT_LOG_OPTIONS: AuditLogQueryOptions = {
	search: '',
	severities: [],
	eventTypes: [],
	actors: [],
	from: '',
	to: '',
	page: 1,
	pageSize: 10,
	sorts: DEFAULT_AUDIT_SORTS
};

/** Longest free-text search term accepted from the URL. */
const MAX_SEARCH_LENGTH = 100;
/** Longest single event-category value accepted from the URL. */
const MAX_EVENT_TYPE_LENGTH = 100;
/** Hard cap on how many values one multi-select filter may carry. */
const MAX_MULTI_VALUES = 50;

const UUID = z.string().uuid();

/** Validates the multi-value `severity` param; unknown values are dropped. */
function parseSeverities(raw: string | null): AuditLogSeverity[] {
	const parsed: AuditLogSeverity[] = [];
	for (const value of parseMulti(raw)) {
		if (value === 'all') continue;
		const result = AuditLogSeveritySchema.safeParse(value);
		if (result.success) parsed.push(result.data);
	}
	return parsed.slice(0, MAX_MULTI_VALUES);
}

/** Validates the multi-value `event_type` param (free-text labels from the trail). */
function parseEventTypes(raw: string | null): string[] {
	return parseMulti(raw)
		.map((value) => value.slice(0, MAX_EVENT_TYPE_LENGTH).trim())
		.filter(Boolean)
		.slice(0, MAX_MULTI_VALUES);
}

/** Validates the multi-value `actor` param: UUIDs and/or the `system` sentinel. */
function parseActors(raw: string | null): string[] {
	return parseMulti(raw)
		.filter((value) => value === AUDIT_ACTOR_SYSTEM || UUID.safeParse(value).success)
		.slice(0, MAX_MULTI_VALUES);
}

/** Accepts only parseable instants so a malformed bound never reaches PostgREST. */
function parseInstant(raw: string | null): string {
	if (!raw) return '';
	const value = raw.trim();
	if (!value || Number.isNaN(Date.parse(value))) return '';
	return new Date(value).toISOString();
}

export function sanitizeSearchTerm(term: string): string {
	return term
		.replace(/[%_,()."'\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

export function parseAuditLogQuery(searchParams: URLSearchParams): AuditLogQueryOptions {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : DEFAULT_AUDIT_LOG_OPTIONS.page;

	const rawPageSize = Number.parseInt(
		searchParams.get('page_size') ?? searchParams.get('pageSize') ?? '',
		10
	);
	const pageSize =
		Number.isFinite(rawPageSize) && rawPageSize > 0
			? rawPageSize
			: DEFAULT_AUDIT_LOG_OPTIONS.pageSize;

	const search = (searchParams.get('q') ?? searchParams.get('search') ?? '')
		.slice(0, MAX_SEARCH_LENGTH)
		.trim();

	const severities = parseSeverities(searchParams.get('severity'));
	const eventTypes = parseEventTypes(
		searchParams.get('event_type') ?? searchParams.get('eventType')
	);

	// `actor` is multi-value: real UUIDs and/or the `system` sentinel.
	const actors = parseActors(searchParams.get('actor') ?? searchParams.get('actor_id'));

	// Date bounds are half-open instants: `[from, to)` in the viewer's own
	// local day boundaries (the client converts the picked day(s) to instants).
	const from = parseInstant(searchParams.get('from') ?? searchParams.get('date_from'));
	const to = parseInstant(searchParams.get('to') ?? searchParams.get('date_to'));

	const sortRaw =
		searchParams.get('sort') ?? searchParams.get('sort_by') ?? searchParams.get('sortBy');
	const sorts = parseAuditSorts(sortRaw);

	return {
		search,
		severities,
		eventTypes,
		actors,
		from,
		to,
		page,
		pageSize,
		sorts
	};
}

export interface FetchAuditLogsResult {
	logs: AuditLog[];
	totalCount: number;
	error: string | null;
}

export interface FetchAuditLogsExportResult {
	logs: AuditLog[];
	totalCount: number;
	truncated: boolean;
	error: string | null;
}

/** Hard ceiling for a single audit-trail export (keeps the response bounded). */
export const AUDIT_LOG_EXPORT_MAX_ROWS = 10_000;

/**
 * PostgREST caps one read at 1,000 rows, so an export pages through in chunks
 * of this size rather than issuing one oversized range.
 */
const AUDIT_LOG_EXPORT_CHUNK = 1_000;

interface AuditLogPageResult {
	rows: Record<string, unknown>[];
	count: number;
	error: { message?: string } | null;
}

/** Parses rows one-by-one; corrupt records are skipped and logged. */
function parseAuditLogRows(rows: readonly Record<string, unknown>[]): AuditLog[] {
	const logs: AuditLog[] = [];
	for (const row of rows) {
		const parsed = AuditLogSchema.safeParse(row);
		if (parsed.success) {
			logs.push(parsed.data);
		} else {
			console.warn('Corrupted audit log record skipped:', parsed.error);
		}
	}
	return logs;
}

/**
 * Builds and runs one filtered/sorted page of audit logs. Shared by the
 * paginated view (`fetchAuditLogs`) and the full export
 * (`fetchAuditLogsForExport`) so both honour identical filter semantics.
 */
async function runAuditLogPage(
	supabase: SupabaseClient,
	opts: AuditLogQueryOptions,
	from: number,
	to: number
): Promise<AuditLogPageResult> {
	// A PostgREST builder is a single-use thenable, so each retry starts from a
	// freshly built query (see withTransportRetry).
	const buildQuery = () => {
		let query = supabase
			.schema('api')
			.from('audit_logs')
			.select('*, user_profiles(first_name, last_name, role)', { count: 'exact' });

		const term = sanitizeSearchTerm(opts.search);
		if (term) {
			const searchParts = [`details.ilike.%${term}%`, `event_type.ilike.%${term}%`];
			if (UUID.safeParse(term).success) {
				searchParts.push(`log_id.eq.${term}`);
				searchParts.push(`actor_id.eq.${term}`);
			}
			query = query.or(searchParts.join(','));
		}

		// Multi-value filters OR within their dimension; separate dimensions AND.
		if (opts.severities.length > 0) {
			query = query.in('severity_level', opts.severities);
		}

		if (opts.eventTypes.length > 0) {
			query = query.in('event_type', opts.eventTypes);
		}

		// `system` matches the NULL-actor rows (automation, cron, break-glass).
		const namedActors = opts.actors.filter((actor) => actor !== AUDIT_ACTOR_SYSTEM);
		const includesSystem = opts.actors.length !== namedActors.length;
		if (namedActors.length > 0 && includesSystem) {
			const parts = namedActors.map((actor) => `actor_id.eq.${actor}`);
			parts.push('actor_id.is.null');
			query = query.or(parts.join(','));
		} else if (namedActors.length > 0) {
			query = query.in('actor_id', namedActors);
		} else if (includesSystem) {
			query = query.is('actor_id', null);
		}

		// Half-open `[from, to)` on the timestamp column.
		if (opts.from) query = query.gte('timestamp', opts.from);
		if (opts.to) query = query.lt('timestamp', opts.to);

		const activeSorts = opts.sorts && opts.sorts.length > 0 ? opts.sorts : DEFAULT_AUDIT_SORTS;
		for (const s of activeSorts) {
			query = query.order(s.column, { ascending: s.dir === 'asc' });
		}

		return query;
	};

	// A transient transport blip (undici ConnectTimeoutError) must not blank the
	// page; a failed attempt applied nothing, so a retry is safe.
	const { data, count, error } = await withTransportRetry(() => buildQuery().range(from, to));
	if (error) {
		return { rows: [], count: 0, error };
	}
	return { rows: (data ?? []) as Record<string, unknown>[], count: count ?? 0, error: null };
}

export async function fetchAuditLogs(
	supabase: SupabaseClient,
	options: Partial<AuditLogQueryOptions> = {}
): Promise<FetchAuditLogsResult> {
	const opts: AuditLogQueryOptions = {
		...DEFAULT_AUDIT_LOG_OPTIONS,
		...options
	};

	const from = (opts.page - 1) * opts.pageSize;
	const to = opts.page * opts.pageSize - 1;
	const page = await runAuditLogPage(supabase, opts, from, to);

	if (page.error) {
		console.error('Failed to fetch audit logs:', page.error);
		return {
			logs: [],
			totalCount: 0,
			error: page.error.message || 'Failed to fetch audit logs'
		};
	}

	return {
		logs: parseAuditLogRows(page.rows),
		totalCount: page.count,
		error: null
	};
}

/**
 * Collects every audit log matching `options` (same filters + sort as the
 * paginated view) for export, paging internally and stopping at `maxRows`.
 * `truncated` is true when more rows matched than were collected.
 */
export async function fetchAuditLogsForExport(
	supabase: SupabaseClient,
	options: Partial<AuditLogQueryOptions> = {},
	maxRows: number = AUDIT_LOG_EXPORT_MAX_ROWS
): Promise<FetchAuditLogsExportResult> {
	const opts: AuditLogQueryOptions = {
		...DEFAULT_AUDIT_LOG_OPTIONS,
		...options
	};

	const logs: AuditLog[] = [];
	let totalCount = 0;
	let fetched = 0;

	while (fetched < maxRows) {
		const size = Math.min(AUDIT_LOG_EXPORT_CHUNK, maxRows - fetched);
		const page = await runAuditLogPage(supabase, opts, fetched, fetched + size - 1);

		if (page.error) {
			console.error('Failed to fetch audit logs for export:', page.error);
			return {
				logs: [],
				totalCount: 0,
				truncated: false,
				error: page.error.message || 'Failed to fetch audit logs'
			};
		}

		totalCount = page.count;
		// Defensive: never accept more rows than this chunk (or the cap) allowed,
		// so the export cap holds even if the backend over-returns.
		const rows = page.rows.slice(0, size);
		logs.push(...parseAuditLogRows(rows));
		fetched += rows.length;
		if (rows.length < size) break;
	}

	return {
		logs,
		totalCount,
		truncated: totalCount > fetched,
		error: null
	};
}

/**
 * Distinct event categories in the trail (with frequency counts) for the
 * filter picker. The `api.list_audit_event_types` RPC is gated on
 * `audit_logs.view`, so an unpermitted caller receives no rows.
 */
export async function fetchAuditLogEventTypes(
	supabase: SupabaseClient
): Promise<AuditLogEventTypeOption[]> {
	// Retry transport blips so one failed request cannot empty the picker; the
	// condensed message keeps the undici dump out of the server log.
	const { data, error } = await withTransportRetry(() =>
		supabase.schema('api').rpc('list_audit_event_types')
	);
	if (error) {
		console.error('Failed to fetch audit log event types:', formatSupabaseError(error));
		return [];
	}
	return (data ?? []) as AuditLogEventTypeOption[];
}

/**
 * Actors that actually appear in the trail, for the filter picker. The
 * `api.list_audit_actors` RPC is gated on `audit_logs.view` and derives from
 * the audit trail itself — never the full `/users` directory. Archived users
 * are included (the RPC reads `private.user_profiles` directly), and a
 * nameless profile falls back to its email.
 */
export async function fetchAuditLogActors(
	supabase: SupabaseClient
): Promise<AuditLogActorOption[]> {
	const { data, error } = await withTransportRetry(() =>
		supabase.schema('api').rpc('list_audit_actors')
	);
	if (error) {
		console.error('Failed to fetch audit log actors:', formatSupabaseError(error));
		return [];
	}
	return (data ?? []) as AuditLogActorOption[];
}
