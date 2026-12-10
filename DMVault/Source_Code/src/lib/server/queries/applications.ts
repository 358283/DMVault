import type { SupabaseClient } from '@supabase/supabase-js';
import {
	APPLICATION_STATUS,
	ClientFilingSchema,
	DEFAULT_SORTS,
	IpApplicationSchema,
	LookupEntrySchema,
	SORTABLE_COLUMNS,
	type ApplicationSort,
	type ApplicationSortColumn,
	type ApplicationStatus,
	type ClientFiling,
	type IpApplication,
	type LookupEntry
} from '$lib/features/applications/types';

export const PAGE_SIZE = 10;

export type { ApplicationSort, ApplicationSortColumn };

export interface ApplicationQueryParams {
	page: number;
	search: string;
	status: ApplicationStatus | 'all';
	typeId: number | 'all';
	missingAppNum: boolean;
	/** Multi-column sort stack; array order = sort priority. */
	sorts: ApplicationSort[];
}

export interface ApplicationPage {
	applications: IpApplication[];
	totalCount: number;
	pageCount: number;
}

const DEFAULT_PARAMS: ApplicationQueryParams = {
	page: 1,
	search: '',
	status: 'all',
	typeId: 'all',
	missingAppNum: false,
	sorts: DEFAULT_SORTS
};

/**
 * Parses the `sort` param (`column:dir,column:dir`, priority-ordered).
 * Invalid entries are dropped and duplicate columns keep their first
 * occurrence; falls back to the default stack when nothing valid remains.
 */
function parseSorts(raw: string): ApplicationSort[] {
	const sorts: ApplicationSort[] = [];
	for (const part of raw.split(',')) {
		const [column, dir] = part.split(':');
		if (
			!(SORTABLE_COLUMNS as readonly string[]).includes(column) ||
			(dir !== 'asc' && dir !== 'desc') ||
			sorts.some((s) => s.column === column)
		) {
			continue;
		}
		sorts.push({ column: column as ApplicationSortColumn, dir });
	}
	return sorts.length > 0 ? sorts : DEFAULT_PARAMS.sorts;
}

/** Parses & validates the applications list URL search params. Pure. */
export function parseApplicationQuery(searchParams: URLSearchParams): ApplicationQueryParams {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : DEFAULT_PARAMS.page;

	const search = (searchParams.get('search') ?? '').slice(0, 100).trim();

	const rawStatus = searchParams.get('status') ?? '';
	const status = (APPLICATION_STATUS as readonly string[]).includes(rawStatus)
		? (rawStatus as ApplicationStatus)
		: DEFAULT_PARAMS.status;

	const rawType = Number.parseInt(searchParams.get('type') ?? '', 10);
	const typeId = Number.isFinite(rawType) && rawType > 0 ? rawType : DEFAULT_PARAMS.typeId;

	const missingAppNum = ['1', 'true'].includes(searchParams.get('missingAppNum') ?? '');

	const sorts = parseSorts(searchParams.get('sort') ?? '');

	return { page, search, status, typeId, missingAppNum, sorts };
}

/**
 * Strips PostgREST filter metacharacters and ILIKE wildcards from user input
 * before it is interpolated into `.or()` filter strings (injection guard).
 */
export function sanitizeSearchTerm(term: string): string {
	return term
		.replace(/[%_,()."'\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Parses raw DB rows one-by-one. Malformed rows are logged and skipped instead
 * of failing the whole page (resilient parsing rule).
 */
export function parseApplicationRows(rows: unknown[]): IpApplication[] {
	const applications: IpApplication[] = [];
	for (const row of rows) {
		const parsed = IpApplicationSchema.safeParse(row);
		if (parsed.success) {
			applications.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed ip_applications row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return applications;
}

/** Resolves client ids whose name/email matches the search term (for cross-table search). */
async function findMatchingClientIds(supabase: SupabaseClient, term: string): Promise<string[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('client_profiles')
		.select('client_id')
		.or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,email.ilike.%${term}%`)
		.limit(50);

	if (error) {
		console.error('Client search failed:', error);
		return [];
	}
	return (data ?? []).map((row: { client_id: string }) => row.client_id);
}

/**
 * Fetches one page of applications from Supabase with all filtering, searching,
 * sorting, and pagination performed server-side (RLS-gated session client).
 */
export async function fetchApplications(
	supabase: SupabaseClient,
	params: ApplicationQueryParams
): Promise<ApplicationPage> {
	let query = supabase
		.schema('api')
		.from('ip_applications')
		.select(
			`*,
			client_profiles!left (first_name, last_name, email),
			type_of_invention!left (id, name),
			pre_protection_status!left (id, name),
			type_of_office_action!left (id, name)`,
			{ count: 'exact' }
		);

	if (params.status !== 'all') query = query.eq('status', params.status);
	if (params.typeId !== 'all') query = query.eq('type_of_invention_id', params.typeId);
	if (params.missingAppNum) {
		query = query.or('application_number.is.null,application_number.eq.');
	}

	const term = sanitizeSearchTerm(params.search);
	if (term) {
		const clientIds = await findMatchingClientIds(supabase, term);
		const orParts = [`title_of_invention.ilike.%${term}%`, `application_number.ilike.%${term}%`];
		if (clientIds.length > 0) orParts.push(`client_id.in.(${clientIds.join(',')})`);
		query = query.or(orParts.join(','));
	}

	for (const { column, dir } of params.sorts) {
		if (column === 'client') {
			query = query.order('first_name', {
				referencedTable: 'client_profiles',
				ascending: dir === 'asc'
			});
		} else {
			query = query.order(column, { ascending: dir === 'asc', nullsFirst: false });
		}
	}
	// Stable tie-breaker (also the default ordering)
	if (!params.sorts.some((s) => s.column === 'created_at')) {
		query = query.order('created_at', { ascending: false });
	}

	const from = (params.page - 1) * PAGE_SIZE;
	query = query.range(from, from + PAGE_SIZE - 1);

	const { data, error, count } = await query;

	if (error) {
		console.error('Failed to fetch applications:', error);
		throw new Error('applications.fetch_failed', { cause: error });
	}

	const totalCount = count ?? 0;
	return {
		applications: parseApplicationRows(data ?? []),
		totalCount,
		pageCount: Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
	};
}

// ─── Detail page queries ──────────────────────────────────────────────────────

/**
 * Fetches a single application with embedded relations via the RLS-gated
 * session client. Returns null when the row does not exist OR is invisible to
 * the caller (team-scoped RLS) — the page maps both to a 404 so existence of
 * other teams' applications is never leaked.
 */
export async function fetchApplicationById(
	supabase: SupabaseClient,
	applicationId: string
): Promise<IpApplication | null> {
	const { data, error } = await supabase
		.schema('api')
		.from('ip_applications')
		.select(
			`*,
			client_profiles!left (first_name, last_name, email),
			type_of_invention!left (id, name),
			pre_protection_status!left (id, name),
			type_of_office_action!left (id, name)`
		)
		.eq('application_id', applicationId)
		.maybeSingle();

	if (error) {
		console.error('Failed to fetch application:', error);
		throw new Error('application.fetch_failed', { cause: error });
	}
	if (!data) return null;

	const parsed = IpApplicationSchema.safeParse(data);
	if (!parsed.success) {
		console.error('Malformed ip_applications row:', JSON.stringify(parsed.error.issues[0] ?? {}));
		throw new Error('application.malformed', { cause: parsed.error });
	}
	return parsed.data;
}

/**
 * Fetches one client's filings for the client detail page "Application
 * Filings" card, newest first. Archived rows are excluded by the
 * api.ip_applications view; team visibility stays RLS-enforced.
 */
export async function fetchClientApplications(
	supabase: SupabaseClient,
	clientId: string
): Promise<ClientFiling[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('ip_applications')
		.select(
			`application_id, application_number, title_of_invention, status, filling_date, created_at,
			type_of_invention!left (id, name)`
		)
		.eq('client_id', clientId)
		.order('created_at', { ascending: false });

	if (error) {
		console.error('Failed to fetch client applications:', error);
		throw new Error('client_applications.fetch_failed', { cause: error });
	}

	// Resilient row-by-row parsing (same rule as parseApplicationRows)
	return (data ?? []).flatMap((row) => {
		const parsed = ClientFilingSchema.safeParse(row);
		if (parsed.success) return [parsed.data];
		console.warn(
			'Skipping malformed ip_applications row:',
			JSON.stringify(parsed.error.issues[0] ?? {})
		);
		return [];
	});
}

type LookupTable = 'type_of_invention' | 'pre_protection_status' | 'type_of_office_action';

/** Shared lookup-list fetcher with resilient row-by-row parsing. */
async function fetchLookupEntries(
	supabase: SupabaseClient,
	table: LookupTable
): Promise<LookupEntry[]> {
	// type_of_invention carries display metadata for the intake cards; the
	// other lookups only expose id + name, so select per-table.
	const columns = table === 'type_of_invention' ? 'id, name, description, tag' : 'id, name';
	const { data, error } = await supabase
		.schema('api')
		.from(table)
		.select(columns)
		.order('id', { ascending: true });

	if (error) {
		console.error(`Failed to fetch ${table}:`, error);
		return [];
	}

	return (data ?? []).flatMap((row) => {
		const parsed = LookupEntrySchema.safeParse(row);
		if (parsed.success) return [parsed.data];
		console.warn(`Skipping malformed ${table} row:`, row);
		return [];
	});
}

/** Fetches the invention-type lookup list for the filter popover. */
export async function fetchInventionTypes(supabase: SupabaseClient): Promise<LookupEntry[]> {
	return fetchLookupEntries(supabase, 'type_of_invention');
}

/** Fetches the pre-protection-status lookup list for the detail edit form. */
export async function fetchProtectionStatuses(supabase: SupabaseClient): Promise<LookupEntry[]> {
	return fetchLookupEntries(supabase, 'pre_protection_status');
}

/** Fetches the office-action lookup list for the detail edit form. */
export async function fetchOfficeActions(supabase: SupabaseClient): Promise<LookupEntry[]> {
	return fetchLookupEntries(supabase, 'type_of_office_action');
}

/** Role names that are valid team_assigned values (api.get_team_roles RPC). */
export async function fetchTeamRoles(supabase: SupabaseClient): Promise<string[]> {
	const { data, error } = await supabase.schema('api').rpc('get_team_roles');

	if (error) {
		console.error('Failed to fetch team roles:', error);
		return [];
	}
	return Array.isArray(data) ? data.filter((role): role is string => typeof role === 'string') : [];
}
