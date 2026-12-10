import type { SupabaseClient } from '@supabase/supabase-js';
import {
	ArchivedItemsPayloadSchema,
	RestoreOutcomeListSchema,
	ARCHIVE_PAGE_SIZE,
	type ArchivedItemsPayload,
	type ArchiveCategoryFilter,
	type ArchiveFilters,
	type RestoreOutcome
} from '$lib/features/archive/types';
import { ARCHIVE_TYPE_PARAM_MAP, parseArchiveSorts } from '$lib/features/archive/helpers';
import type { RestoreSelection } from '$lib/features/archive/helpers';

export interface ArchiveQuery extends ArchiveFilters {
	page: number;
	pageSize: number;
}

const ARCHIVE_CATEGORIES: readonly ArchiveCategoryFilter[] = [
	'all',
	'expiring',
	'client',
	'application',
	'file'
];

/**
 * Parses the archive table's URL state. `category` is canonical; the legacy
 * `?type=` deep links used by entity pages still map onto it.
 */
export function parseArchiveQuery(searchParams: URLSearchParams): ArchiveQuery {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

	const rawCategory = searchParams.get('category') ?? '';
	const legacyType = searchParams.get('type') ?? '';
	const category = ARCHIVE_CATEGORIES.includes(rawCategory as ArchiveCategoryFilter)
		? (rawCategory as ArchiveCategoryFilter)
		: (ARCHIVE_TYPE_PARAM_MAP[legacyType] ?? 'all');

	const search = (searchParams.get('q') ?? searchParams.get('search') ?? '').slice(0, 100).trim();

	return {
		page,
		pageSize: ARCHIVE_PAGE_SIZE,
		search,
		category,
		sorts: parseArchiveSorts(searchParams.get('sort'))
	};
}

/**
 * Fetches all archived rows visible to the caller, with relational context.
 * The RPC filters categories by the caller's *.archive permissions and raises
 * when the caller holds none of them (the page load pre-checks too).
 */
export async function fetchArchivedItems(supabase: SupabaseClient): Promise<ArchivedItemsPayload> {
	const { data, error } = await supabase.schema('api').rpc('list_archived_items');
	if (error) throw new Error(error.message);
	return ArchivedItemsPayloadSchema.parse(data);
}

/**
 * Batch-restores archived items (topological order inside the RPC).
 * Returns per-item outcomes; the caller writes audit entries.
 */
export async function restoreArchivedItems(
	supabase: SupabaseClient,
	items: RestoreSelection[]
): Promise<RestoreOutcome[]> {
	const { data, error } = await supabase
		.schema('api')
		.rpc('restore_archived_items', { p_items: items });
	if (error) throw new Error(error.message);
	return RestoreOutcomeListSchema.parse(data);
}
