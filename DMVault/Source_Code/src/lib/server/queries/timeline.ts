import type { SupabaseClient } from '@supabase/supabase-js';
import {
	APPLICATION_STATUS,
	IpApplicationSchema,
	type ApplicationStatus,
	type IpApplication
} from '$lib/features/applications/types';
import { sanitizeSearchTerm } from '$lib/server/queries/applications';
import {
	ApplicationTaskSchema,
	CalendarApplicationSchema,
	DEFAULT_TIMELINE_SORTS,
	TIMELINE_SORTABLE_COLUMNS,
	UserNameRecordSchema,
	type ApplicationTask,
	type CalendarApplication,
	type TimelineSort,
	type TimelineSortColumn,
	type TimelineStatusFilter,
	type TimelineView,
	type UserNameRecord
} from '$lib/features/timeline/types';
import { todayLocalISO, type MonthRef } from '$lib/features/timeline/helpers';

export const TIMELINE_PAGE_SIZE = 3;

export interface TimelineQueryParams {
	page: number;
	search: string;
	status: TimelineStatusFilter;
	team: string | 'all';
	sorts: TimelineSort[];
	view: TimelineView;
	/** Raw `month` param (validated/normalized by parseMonthParam in helpers). */
	month: string | null;
}

export interface TimelinePage {
	applications: IpApplication[];
	totalCount: number;
	pageCount: number;
	overdueCount: number;
}

const DEFAULT_PARAMS: TimelineQueryParams = {
	page: 1,
	search: '',
	status: 'all',
	team: 'all',
	sorts: DEFAULT_TIMELINE_SORTS,
	view: 'list',
	month: null
};

/** Parses `column:dir,column:dir`, dropping invalid entries and duplicates. */
function parseTimelineSorts(raw: string): TimelineSort[] {
	const sorts: TimelineSort[] = [];
	for (const part of raw.split(',')) {
		const [column, dir] = part.split(':');
		if (
			!(TIMELINE_SORTABLE_COLUMNS as readonly string[]).includes(column) ||
			(dir !== 'asc' && dir !== 'desc') ||
			sorts.some((s) => s.column === column)
		) {
			continue;
		}
		sorts.push({ column: column as TimelineSortColumn, dir });
	}
	return sorts.length > 0 ? sorts : DEFAULT_PARAMS.sorts;
}

/** Parses & validates the timeline URL search params. Pure. */
export function parseTimelineQuery(searchParams: URLSearchParams): TimelineQueryParams {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : DEFAULT_PARAMS.page;

	const search = (searchParams.get('search') ?? '').slice(0, 100).trim();

	const rawStatus = searchParams.get('status') ?? '';
	const status: TimelineStatusFilter =
		rawStatus === 'overdue' || (APPLICATION_STATUS as readonly string[]).includes(rawStatus)
			? (rawStatus as TimelineStatusFilter)
			: DEFAULT_PARAMS.status;

	const rawTeam = (searchParams.get('team') ?? '').slice(0, 100).trim();
	const team = rawTeam === '' ? DEFAULT_PARAMS.team : rawTeam;

	const rawView = searchParams.get('view') ?? '';
	const view: TimelineView = rawView === 'calendar' ? 'calendar' : DEFAULT_PARAMS.view;

	const rawMonth = searchParams.get('month');
	const month = rawMonth && /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : null;

	return {
		page,
		search,
		status,
		team,
		sorts: parseTimelineSorts(searchParams.get('sort') ?? ''),
		view,
		month
	};
}

/** Row-by-row zod parsing (resilient parsing rule — malformed rows are skipped). */
export function parseTaskRows(rows: unknown[]): ApplicationTask[] {
	const tasks: ApplicationTask[] = [];
	for (const row of rows) {
		const parsed = ApplicationTaskSchema.safeParse(row);
		if (parsed.success) {
			tasks.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed application_tasks row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return tasks;
}

function parseApplicationRows(rows: unknown[]): IpApplication[] {
	const applications: IpApplication[] = [];
	for (const row of rows) {
		const parsed = IpApplicationSchema.safeParse(row);
		if (parsed.success) applications.push(parsed.data);
	}
	return applications;
}

/** Resolves client ids whose name/email matches the term (cross-table search). */
async function findMatchingClientIds(supabase: SupabaseClient, term: string): Promise<string[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('client_profiles')
		.select('client_id')
		.or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,email.ilike.%${term}%`)
		.limit(50);

	if (error) {
		console.error('Timeline client search failed:', error);
		return [];
	}
	return (data ?? []).map((row: { client_id: string }) => row.client_id);
}

/** PostgREST search OR-clause for title / app # / matched clients. */
function buildSearchOrClause(term: string, clientIds: string[]): string | null {
	if (!term) return null;
	const orParts = [`title_of_invention.ilike.%${term}%`, `application_number.ilike.%${term}%`];
	if (clientIds.length > 0) orParts.push(`client_id.in.(${clientIds.join(',')})`);
	return orParts.join(',');
}

/**
 * Fetches one page of timeline cards with server-side filter/search/sort/
 * pagination via the RLS-gated session client (team scoping lives in RLS).
 */
export async function fetchTimelinePage(
	supabase: SupabaseClient,
	params: TimelineQueryParams
): Promise<TimelinePage> {
	const todayISO = todayLocalISO();
	const term = sanitizeSearchTerm(params.search);
	const clientIds = term ? await findMatchingClientIds(supabase, term) : [];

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

	if (params.status === 'overdue') {
		query = query.lt('deadline', todayISO).neq('status', 'Completed');
	} else if (params.status !== 'all') {
		query = query.eq('status', params.status);
	}
	if (params.team !== 'all') query = query.eq('team_assigned', params.team);
	const orClause = buildSearchOrClause(term, clientIds);
	if (orClause) query = query.or(orClause);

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
	if (!params.sorts.some((s) => s.column === 'created_at')) {
		query = query.order('created_at', { ascending: false });
	}

	const from = (params.page - 1) * TIMELINE_PAGE_SIZE;
	query = query.range(from, from + TIMELINE_PAGE_SIZE - 1);

	// Overdue pill badge: total count ignores the active filters (it's a shortcut).
	const overdueQuery = supabase
		.schema('api')
		.from('ip_applications')
		.select('application_id', { count: 'exact', head: true })
		.lt('deadline', todayISO)
		.neq('status', 'Completed');

	const [{ data, error, count }, { count: overdueCount, error: overdueError }] = await Promise.all([
		query,
		overdueQuery
	]);

	if (error) {
		console.error('Failed to fetch timeline applications:', error);
		throw new Error('timeline.fetch_failed', { cause: error });
	}
	if (overdueError) console.error('Failed to count overdue applications:', overdueError);

	const totalCount = count ?? 0;
	return {
		applications: parseApplicationRows(data ?? []),
		totalCount,
		pageCount: Math.max(1, Math.ceil(totalCount / TIMELINE_PAGE_SIZE)),
		overdueCount: overdueCount ?? 0
	};
}

/** Tasks for the given visible applications (scoping mirrors the old page). */
export async function fetchTimelineTasks(
	supabase: SupabaseClient,
	applicationIds: string[]
): Promise<ApplicationTask[]> {
	if (applicationIds.length === 0) return [];

	const { data, error } = await supabase
		.schema('api')
		.from('application_tasks')
		.select('*')
		.in('application_id', applicationIds)
		.order('created_at', { ascending: true });

	if (error) {
		console.error('Failed to fetch timeline tasks:', error);
		return [];
	}
	return parseTaskRows(data ?? []);
}

/**
 * Staff name directory via the two-tier RPC (user_profiles is gated behind
 * users.view, which team roles do not hold — direct embeds would return null).
 * `ids` null/empty = all users.
 */
export async function fetchUserNames(
	supabase: SupabaseClient,
	ids?: string[]
): Promise<UserNameRecord[]> {
	const { data, error } = await supabase
		.schema('api')
		.rpc('list_user_names', { p_ids: ids && ids.length > 0 ? ids : null });

	if (error) {
		console.error('Failed to fetch user names:', error);
		return [];
	}
	return (data ?? []).flatMap((row: unknown) => {
		const parsed = UserNameRecordSchema.safeParse(row);
		return parsed.success ? [parsed.data] : [];
	});
}

export interface CalendarData {
	applications: CalendarApplication[];
	tasks: ApplicationTask[];
}

/**
 * Fetches everything the month grid renders: all visible applications matching
 * the active filters (lean columns) + tasks due within the grid range, scoped
 * to those applications (RLS on tasks is permission-wide, not team-scoped, so
 * the application set is the scoping boundary).
 */
export async function fetchCalendarData(
	supabase: SupabaseClient,
	params: TimelineQueryParams,
	monthRange: { from: string; to: string }
): Promise<CalendarData> {
	const todayISO = todayLocalISO();
	const term = sanitizeSearchTerm(params.search);
	const clientIds = term ? await findMatchingClientIds(supabase, term) : [];

	let query = supabase
		.schema('api')
		.from('ip_applications')
		.select('application_id, title_of_invention, status, deadline, team_assigned');

	if (params.status === 'overdue') {
		query = query.lt('deadline', todayISO).neq('status', 'Completed');
	} else if (params.status !== 'all') {
		query = query.eq('status', params.status);
	}
	if (params.team !== 'all') query = query.eq('team_assigned', params.team);
	const orClause = buildSearchOrClause(term, clientIds);
	if (orClause) query = query.or(orClause);

	const { data, error } = await query.order('deadline', {
		ascending: true,
		nullsFirst: false
	});

	if (error) {
		console.error('Failed to fetch calendar applications:', error);
		throw new Error('timeline.calendar_fetch_failed', { cause: error });
	}

	const applications = (data ?? []).flatMap((row: unknown) => {
		const parsed = CalendarApplicationSchema.safeParse(row);
		return parsed.success ? [parsed.data] : [];
	});

	const ids = applications.map((a: CalendarApplication) => a.application_id);
	let tasks: ApplicationTask[] = [];
	if (ids.length > 0) {
		const { data: taskData, error: taskError } = await supabase
			.schema('api')
			.from('application_tasks')
			.select('*')
			.in('application_id', ids)
			.not('due_date', 'is', null)
			.gte('due_date', monthRange.from)
			.lte('due_date', monthRange.to)
			.order('due_date', { ascending: true });

		if (taskError) console.error('Failed to fetch calendar tasks:', taskError);
		else tasks = parseTaskRows(taskData ?? []);
	}

	return { applications, tasks };
}

// Re-export for the route layer (keeps MonthRef construction out of components).
export type { MonthRef };
export type { ApplicationStatus };
