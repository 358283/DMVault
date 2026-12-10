import { json } from '@sveltejs/kit';
import { hasPermission } from '$lib/constants/permissions';
import { SEARCH_CATEGORY_PERMISSIONS } from '$lib/features/search/types';
import {
	MIN_TERM_LENGTH,
	categoriesForFilter,
	parseSearchQuery,
	sanitizeSearchTerm,
	searchAll
} from '$lib/server/queries/search';
import type { RequestHandler } from './$types';

/**
 * Universal search endpoint backing the admin navbar search bar.
 *
 * Every category query runs through the request-scoped client, so RLS scopes
 * the rows; the permission pre-filter on top keeps categories the caller
 * cannot view out of the response entirely (no existence leak).
 */
export const GET: RequestHandler = async ({ url, locals: { supabase, safeGetSession } }) => {
	const noStore = { 'cache-control': 'no-store' };

	const { session } = await safeGetSession();
	if (!session) return json({ results: [] }, { status: 401, headers: noStore });

	const { term, filter } = parseSearchQuery(url.searchParams);
	if (sanitizeSearchTerm(term).length < MIN_TERM_LENGTH) {
		return json({ results: [] }, { headers: noStore });
	}

	const { data: permissions, error: permError } = await supabase
		.schema('api')
		.rpc('get_my_permissions');

	if (permError) {
		// Fail closed — without the permission set the categories cannot be scoped.
		console.error('Search: permission lookup failed:', permError);
		return json({ results: [] }, { headers: noStore });
	}

	const categories = categoriesForFilter(filter).filter((category) =>
		hasPermission(permissions ?? [], SEARCH_CATEGORY_PERMISSIONS[category])
	);

	const results = await searchAll(supabase, term, categories);
	return json({ results }, { headers: noStore });
};
