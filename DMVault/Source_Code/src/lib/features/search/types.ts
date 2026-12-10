import { z } from 'zod';
import type { PermissionKey } from '$lib/constants/permissions';

/** Searchable entity categories (array order = result section order). */
export const SEARCH_CATEGORIES = ['applications', 'clients', 'users', 'invoices', 'files'] as const;
export type SearchCategory = (typeof SEARCH_CATEGORIES)[number];

/** Dropdown filter value: one category or every permitted category. */
export type SearchFilter = 'all' | SearchCategory;

export const SEARCH_CATEGORY_LABELS: Record<SearchCategory, string> = {
	applications: 'Applications',
	clients: 'Clients',
	users: 'Users',
	invoices: 'Invoices',
	files: 'Files'
};

/**
 * View permission gating each category (mirrors the sidebar `.view` keys).
 * Drives both the dropdown options and the server-side category filter —
 * RLS remains the enforcement layer underneath.
 */
export const SEARCH_CATEGORY_PERMISSIONS: Record<SearchCategory, PermissionKey> = {
	applications: 'applications.view',
	clients: 'clients.view',
	users: 'users.view',
	invoices: 'invoices.view',
	files: 'files.view'
};

/** One match row in the results dropdown; `href` is built server-side. */
export const SearchResultItemSchema = z.object({
	type: z.enum(SEARCH_CATEGORIES),
	id: z.string(),
	title: z.string(),
	subtitle: z.string().nullable(),
	href: z.string()
});
export type SearchResultItem = z.infer<typeof SearchResultItemSchema>;

/** Payload of `GET /api/search`. */
export const SearchResponseSchema = z.object({
	results: z.array(SearchResultItemSchema)
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;
