import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getClientDisplayName } from '$lib/features/clients/types';
import { getInvoiceClientName, getInvoiceDisplayNumber } from '$lib/features/invoices/types';
import {
	SEARCH_CATEGORIES,
	type SearchCategory,
	type SearchFilter,
	type SearchResultItem
} from '$lib/features/search/types';
import { getUserDisplayName } from '$lib/features/users/types';
import { fetchInvoices } from './invoices';
import { fetchUsers } from './users';

/** Matches returned per category — the dropdown is an autocomplete, not a list page. */
export const SEARCH_LIMIT = 5;
/** Minimum term length a search will run for (mirrored by the client guard). */
export const MIN_TERM_LENGTH = 2;
const MAX_TERM_LENGTH = 100;

export interface SearchQuery {
	term: string;
	filter: SearchFilter;
}

/** Parses & validates the `/api/search` URL params. Pure. */
export function parseSearchQuery(searchParams: URLSearchParams): SearchQuery {
	const term = (searchParams.get('q') ?? '').slice(0, MAX_TERM_LENGTH).trim();

	const rawFilter = searchParams.get('type') ?? '';
	const filter: SearchFilter =
		rawFilter === 'all' || (SEARCH_CATEGORIES as readonly string[]).includes(rawFilter)
			? (rawFilter as SearchFilter)
			: 'all';

	return { term, filter };
}

/**
 * Strips PostgREST filter metacharacters and ILIKE wildcards from user input
 * before it is interpolated into `.or()` filter strings (injection guard —
 * same rule as the list pages).
 */
export function sanitizeSearchTerm(term: string): string {
	return term
		.replace(/[%_,()."'\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Milder guard for single-column `.ilike()` values: the value is a standalone
 * query parameter (no filter-string injection surface), so only LIKE wildcards
 * and the escape char are stripped. Dots survive — file names contain them.
 */
export function sanitizeLikeTerm(term: string): string {
	return term
		.replace(/[%_\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Categories a filter expands to, in display order. */
export function categoriesForFilter(filter: SearchFilter): SearchCategory[] {
	return filter === 'all' ? [...SEARCH_CATEGORIES] : [filter];
}

/** Joins subtitle fragments, dropping blanks; null when nothing remains. */
export function joinSubtitle(parts: (string | null | undefined)[]): string | null {
	const joined = parts
		.map((part) => part?.trim())
		.filter(Boolean)
		.join(' · ');
	return joined || null;
}

/** Deep link into the client vault, pre-filtered to this exact file (the vault mirrors `?search=`). */
export function fileVaultHref(clientId: string, fileName: string): string {
	return `/files/${clientId}?search=${encodeURIComponent(fileName)}`;
}

/** Resilient row-by-row parsing; malformed rows are logged and skipped. */
function parseRows<T>(rows: unknown[], schema: z.ZodType<T>, label: string): T[] {
	const parsed: T[] = [];
	for (const row of rows) {
		const result = schema.safeParse(row);
		if (result.success) {
			parsed.push(result.data);
		} else {
			console.warn(
				`Search: skipping malformed ${label} row:`,
				JSON.stringify(result.error.issues[0] ?? {})
			);
		}
	}
	return parsed;
}

/** PostgREST many-to-one embeds arrive as an object (or array, version-dependent). */
function embedded<T extends z.ZodType>(schema: T) {
	return z
		.union([schema, z.array(schema)])
		.nullable()
		.optional()
		.transform((value) => {
			const row = Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
			return (row ?? null) as z.infer<T> | null;
		});
}

const EmbeddedClientNameSchema = embedded(
	z.object({
		first_name: z.string(),
		last_name: z.string(),
		middle_name: z.string().nullable(),
		company_name: z.string().nullable(),
		is_individual: z.boolean()
	})
);

// ─── Applications ────────────────────────────────────────────────────────────

const ApplicationMatchSchema = z.object({
	application_id: z.uuid(),
	application_number: z.string().nullable(),
	title_of_invention: z.string(),
	status: z.string(),
	client_profiles: EmbeddedClientNameSchema
});

async function searchApplications(
	supabase: SupabaseClient,
	term: string
): Promise<SearchResultItem[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('ip_applications')
		.select(
			`application_id, application_number, title_of_invention, status,
			client_profiles!left (first_name, last_name, middle_name, company_name, is_individual)`
		)
		.or(`application_number.ilike.%${term}%,title_of_invention.ilike.%${term}%`)
		.order('created_at', { ascending: false })
		.limit(SEARCH_LIMIT);

	if (error) {
		console.error('Search: applications query failed:', error);
		return [];
	}

	return parseRows(data ?? [], ApplicationMatchSchema, 'ip_applications').map((row) => ({
		type: 'applications',
		id: row.application_id,
		title: row.title_of_invention,
		subtitle: joinSubtitle([
			row.application_number,
			row.client_profiles ? getClientDisplayName(row.client_profiles) : null,
			row.status
		]),
		href: `/application/${row.application_id}`
	}));
}

// ─── Clients ─────────────────────────────────────────────────────────────────

const ClientMatchSchema = z.object({
	client_id: z.uuid(),
	is_individual: z.boolean(),
	first_name: z.string(),
	last_name: z.string(),
	middle_name: z.string().nullable(),
	company_name: z.string().nullable(),
	email: z.string().nullable()
});

async function searchClients(supabase: SupabaseClient, term: string): Promise<SearchResultItem[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('client_profiles')
		.select('client_id, is_individual, first_name, last_name, middle_name, company_name, email')
		.or(
			`first_name.ilike.%${term}%,last_name.ilike.%${term}%,company_name.ilike.%${term}%,email.ilike.%${term}%`
		)
		.order('created_at', { ascending: false })
		.limit(SEARCH_LIMIT);

	if (error) {
		console.error('Search: clients query failed:', error);
		return [];
	}

	return parseRows(data ?? [], ClientMatchSchema, 'client_profiles').map((row) => ({
		type: 'clients',
		id: row.client_id,
		title: getClientDisplayName(row),
		subtitle: joinSubtitle([row.email, row.is_individual ? 'Individual' : 'Company']),
		href: `/client/${row.client_id}`
	}));
}

// ─── Users ───────────────────────────────────────────────────────────────────

/**
 * Users match in JS against the guarded `list_users` RPC payload (same source
 * and haystack rule as the /users list page) — the staff directory is small,
 * and this picks up email matches, which the `api.user_profiles` view lacks.
 */
async function searchUsers(supabase: SupabaseClient, term: string): Promise<SearchResultItem[]> {
	const lowered = term.toLowerCase();
	const users = await fetchUsers(supabase);

	return users
		.filter((user) => {
			const haystack =
				`${getUserDisplayName(user)} ${user.middle_name ?? ''} ${user.email ?? ''} ${user.role}`.toLowerCase();
			return haystack.includes(lowered);
		})
		.slice(0, SEARCH_LIMIT)
		.map((user) => ({
			type: 'users',
			id: user.user_id,
			title: getUserDisplayName(user),
			subtitle: joinSubtitle([user.email, user.role]),
			href: `/users/${user.user_id}`
		}));
}

// ─── Invoices ────────────────────────────────────────────────────────────────

/**
 * Invoices match in JS against the full ledger (invoice # + client + case
 * title — the same haystack rule as the /invoices list page). The ledger is
 * small, so a single fetch filtered here keeps embedded-relation matching
 * trivial compared to a parameterized SQL variant.
 */
async function searchInvoices(supabase: SupabaseClient, term: string): Promise<SearchResultItem[]> {
	const lowered = term.toLowerCase();
	const invoices = await fetchInvoices(supabase);

	return invoices
		.filter((invoice) => {
			// The invoice number is the only identifier, searchable directly.
			const haystack =
				`${invoice.invoice_number ?? ''} ${getInvoiceClientName(invoice)} ${invoice.ip_applications?.title_of_invention ?? ''}`.toLowerCase();
			return haystack.includes(lowered);
		})
		.slice(0, SEARCH_LIMIT)
		.map((invoice) => ({
			type: 'invoices',
			id: invoice.invoice_id,
			title: getInvoiceDisplayNumber(invoice) ?? 'Draft invoice',
			subtitle: joinSubtitle([getInvoiceClientName(invoice), invoice.status]),
			href: `/invoices/${invoice.invoice_id}`
		}));
}

// ─── Files ───────────────────────────────────────────────────────────────────

const FileMatchSchema = z.object({
	file_id: z.uuid(),
	file_name: z.string(),
	ip_applications: embedded(
		z.object({
			client_id: z.uuid(),
			title_of_invention: z.string()
		})
	)
});

async function searchFiles(supabase: SupabaseClient, term: string): Promise<SearchResultItem[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('file_metadata')
		.select('file_id, file_name, ip_applications!left (client_id, title_of_invention)')
		.ilike('file_name', `%${term}%`)
		.order('created_at', { ascending: false })
		.limit(SEARCH_LIMIT);

	if (error) {
		console.error('Search: files query failed:', error);
		return [];
	}

	return (
		parseRows(data ?? [], FileMatchSchema, 'file_metadata')
			// Rows whose parent application is invisible to the caller carry no
			// client id, so no vault link can be built — drop them.
			.filter((row) => row.ip_applications !== null)
			.map((row) => ({
				type: 'files',
				id: row.file_id,
				title: row.file_name,
				subtitle: row.ip_applications!.title_of_invention,
				href: fileVaultHref(row.ip_applications!.client_id, row.file_name)
			}))
	);
}

// ─── Entry point ─────────────────────────────────────────────────────────────

const SEARCHERS: Record<
	SearchCategory,
	(supabase: SupabaseClient, term: string) => Promise<SearchResultItem[]>
> = {
	applications: searchApplications,
	clients: searchClients,
	users: searchUsers,
	invoices: searchInvoices,
	files: searchFiles
};

/**
 * Runs the given category searches in parallel, preserving category order in
 * the flattened result. A failing category logs and degrades to an empty
 * section instead of failing the whole response.
 */
export async function searchAll(
	supabase: SupabaseClient,
	term: string,
	categories: SearchCategory[]
): Promise<SearchResultItem[]> {
	const sanitized = sanitizeSearchTerm(term);
	if (sanitized.length < MIN_TERM_LENGTH || categories.length === 0) return [];

	const sections = await Promise.all(
		categories.map((category) =>
			// File names keep dots (single-column ilike); the rest use the strict term.
			SEARCHERS[category](
				supabase,
				category === 'files' ? sanitizeLikeTerm(term) : sanitized
			).catch((err: unknown) => {
				console.error(`Search: ${category} failed:`, err);
				return [] as SearchResultItem[];
			})
		)
	);
	return sections.flat();
}
