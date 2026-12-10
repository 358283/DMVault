import type { SupabaseClient } from '@supabase/supabase-js';
import {
	CLIENT_TYPES,
	ClientProfileSchema,
	DEFAULT_SORTS,
	SORTABLE_COLUMNS,
	type ClientProfile,
	type ClientSort,
	type ClientSortColumn,
	type ClientTypeFilter
} from '$lib/features/clients/types';

export const PAGE_SIZE = 10;

export interface ClientQueryParams {
	page: number;
	search: string;
	type: ClientTypeFilter;
	sorts: ClientSort[];
}

export interface ClientPage {
	clients: ClientProfile[];
	totalCount: number;
	pageCount: number;
}

const DEFAULT_PARAMS: ClientQueryParams = {
	page: 1,
	search: '',
	type: 'all',
	sorts: DEFAULT_SORTS
};

function parseSorts(raw: string): ClientSort[] {
	const sorts: ClientSort[] = [];
	for (const part of raw.split(',')) {
		const [column, dir] = part.split(':');
		if (
			!(SORTABLE_COLUMNS as readonly string[]).includes(column) ||
			(dir !== 'asc' && dir !== 'desc') ||
			sorts.some((s) => s.column === column)
		) {
			continue;
		}
		sorts.push({ column: column as ClientSortColumn, dir });
	}
	return sorts.length > 0 ? sorts : DEFAULT_PARAMS.sorts;
}

export function parseClientQuery(searchParams: URLSearchParams): ClientQueryParams {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : DEFAULT_PARAMS.page;

	const search = (searchParams.get('search') ?? '').slice(0, 100).trim();

	const rawType = searchParams.get('type') ?? '';
	const type = (CLIENT_TYPES as readonly string[]).includes(rawType)
		? (rawType as ClientTypeFilter)
		: DEFAULT_PARAMS.type;

	const sorts = parseSorts(searchParams.get('sort') ?? '');

	return { page, search, type, sorts };
}

export function sanitizeSearchTerm(term: string): string {
	return term
		.replace(/[%_,()."'\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

export function parseClientRows(rows: unknown[]): ClientProfile[] {
	const clients: ClientProfile[] = [];
	for (const row of rows) {
		const parsed = ClientProfileSchema.safeParse(row);
		if (parsed.success) {
			clients.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed client_profiles row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return clients;
}

export async function fetchClients(
	supabase: SupabaseClient,
	params: ClientQueryParams
): Promise<ClientPage> {
	let query = supabase.schema('api').from('client_profiles').select('*', { count: 'exact' });

	if (params.type === 'company') {
		query = query.eq('is_individual', false);
	} else if (params.type === 'individual') {
		query = query.eq('is_individual', true);
	}

	const term = sanitizeSearchTerm(params.search);
	if (term) {
		query = query.or(
			`first_name.ilike.%${term}%,last_name.ilike.%${term}%,company_name.ilike.%${term}%,email.ilike.%${term}%,mobile_number.ilike.%${term}%,tin.ilike.%${term}%`
		);
	}

	for (const { column, dir } of params.sorts) {
		if (column === 'name') {
			query = query
				.order('company_name', { ascending: dir === 'asc', nullsFirst: false })
				.order('first_name', { ascending: dir === 'asc', nullsFirst: false })
				.order('last_name', { ascending: dir === 'asc', nullsFirst: false });
		} else if (column === 'type') {
			query = query.order('is_individual', { ascending: dir === 'asc' });
		} else {
			query = query.order(column, { ascending: dir === 'asc', nullsFirst: false });
		}
	}

	if (!params.sorts.some((s) => s.column === 'created_at')) {
		query = query.order('created_at', { ascending: false });
	}

	const from = (params.page - 1) * PAGE_SIZE;
	query = query.range(from, from + PAGE_SIZE - 1);

	const { data, error, count } = await query;

	if (error) {
		console.error('Failed to fetch client profiles:', error);
		throw new Error('clients.fetch_failed', { cause: error });
	}

	const totalCount = count ?? 0;
	return {
		clients: parseClientRows(data ?? []),
		totalCount,
		pageCount: Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
	};
}
