import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchQuarantinedFileIds } from './file-integrity';
import { z } from 'zod';
import {
	FILE_CATEGORIES,
	ClientFolderStatsSchema,
	ClientProfileWithAppsSchema,
	ClientVaultApplicationSchema,
	FileDekSchema,
	FileIntegrityScanSchema,
	FileMetadataSchema,
	KeyDirectoryEntrySchema,
	StorageMetricsRpcSchema,
	SORTABLE_COLUMNS,
	DEFAULT_FOLDER_SORTS,
	type FolderSort,
	type SortColumn,
	type TypeFilter,
	type ApplicationFile,
	type ClientProfileWithApps,
	type ClientVaultApplication,
	type FileDek,
	type FileIntegrityScan,
	type FileMetadata,
	type StorageMetrics
} from '$lib/features/files/types';
import type { ExistingApplicationFile } from '$lib/features/applications/status-requirements';
import { formatName } from '$lib/utils/formatter';

export const PAGE_SIZE = 10;

export interface FilesQueryParams {
	page: number;
	search: string;
	type: TypeFilter;
	sorts: FolderSort[];
}

export interface ClientFolderPage {
	clients: ClientProfileWithApps[];
	totalCount: number;
	pageCount: number;
}

const DEFAULT_PARAMS: FilesQueryParams = {
	page: 1,
	search: '',
	type: 'all',
	sorts: DEFAULT_FOLDER_SORTS
};

export function parseFilesQuery(searchParams: URLSearchParams): FilesQueryParams {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : DEFAULT_PARAMS.page;
	const search = (searchParams.get('search') ?? '').slice(0, 100).trim();
	const rawType = searchParams.get('type') ?? '';
	const type = rawType === 'company' || rawType === 'individual' ? rawType : DEFAULT_PARAMS.type;
	const sorts: FolderSort[] = [];
	for (const part of (searchParams.get('sort') ?? '').split(',')) {
		const [column, dir] = part.split('.');
		if (
			(SORTABLE_COLUMNS as readonly string[]).includes(column) &&
			(dir === 'asc' || dir === 'desc') &&
			!sorts.some((sort) => sort.column === column)
		) {
			sorts.push({ column: column as SortColumn, dir });
		}
	}
	return { page, search, type, sorts: sorts.length > 0 ? sorts : DEFAULT_PARAMS.sorts };
}

function sanitizeSearchTerm(term: string): string {
	return term
		.replace(/[%_,()."'\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Parses raw file_metadata rows, dropping corrupt ones. */
function parseFileRows(rows: unknown[]): FileMetadata[] {
	return rows
		.map((row) => FileMetadataSchema.safeParse(row))
		.filter((r) => r.success)
		.map((r) => r.data);
}

/**
 * Enriches file rows with uploader display names from the key directory
 * (covers all key-holding staff — uploaders are key-holders by construction).
 */
async function enrichWithUploaderNames(
	supabase: SupabaseClient,
	files: FileMetadata[]
): Promise<ApplicationFile[]> {
	if (files.length === 0) return [];
	const { data: directory } = await supabase.schema('api').rpc('list_key_directory');
	const names = new Map<string, string>();
	for (const row of directory ?? []) {
		const parsed = KeyDirectoryEntrySchema.safeParse(row);
		if (!parsed.success) continue;
		const entry = parsed.data;
		names.set(
			entry.user_id,
			formatName(entry.first_name ?? '', entry.middle_name, entry.last_name ?? '') || 'Unknown'
		);
	}
	return files.map((file) => ({
		...file,
		uploader_name: names.get(file.uploader_id ?? '') ?? file.uploader_name ?? 'Unknown'
	}));
}

/** Best-effort quarantine decoration for the vault rows. */
async function enrichWithQuarantine(
	supabase: SupabaseClient,
	files: ApplicationFile[]
): Promise<ApplicationFile[]> {
	if (files.length === 0) return files;
	const quarantined = await fetchQuarantinedFileIds(supabase);
	if (quarantined.size === 0) return files.map((file) => ({ ...file, is_quarantined: false }));
	return files.map((file) => ({ ...file, is_quarantined: quarantined.has(file.file_id) }));
}

/**
 * Fetches the (unarchived) files of one application with uploader display
 * names. RLS scopes rows to files the caller can access (uploader / team /
 * System Admin / DEK holder); names come from the key directory — uploaders
 * are key-holding staff by construction.
 */
export async function fetchApplicationFiles(
	supabase: SupabaseClient,
	applicationId: string
): Promise<ApplicationFile[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('file_metadata')
		.select('*')
		.eq('application_id', applicationId)
		.order('created_at', { ascending: false });

	if (error) {
		console.error('Failed to fetch application files:', error);
		return [];
	}

	return enrichWithQuarantine(
		supabase,
		await enrichWithUploaderNames(supabase, parseFileRows(data ?? []))
	);
}

/**
 * Fetches the (unarchived) files across many applications in one round-trip —
 * the client vault page (`/files/[id]`) needs every file of every application
 * of one client. Same RLS scoping and name enrichment as the single-app query.
 */
export async function fetchFilesForApplications(
	supabase: SupabaseClient,
	applicationIds: string[]
): Promise<ApplicationFile[]> {
	if (applicationIds.length === 0) return [];
	const { data, error } = await supabase
		.schema('api')
		.from('file_metadata')
		.select('*')
		.in('application_id', applicationIds)
		.order('created_at', { ascending: false });

	if (error) {
		console.error('Failed to fetch files for applications:', error);
		return [];
	}

	return enrichWithQuarantine(
		supabase,
		await enrichWithUploaderNames(supabase, parseFileRows(data ?? []))
	);
}

const ApplicationFileSummarySchema = z.object({
	file_id: z.uuid(),
	application_id: z.uuid(),
	file_name: z.string(),
	category: z.enum(FILE_CATEGORIES).default('Other')
});

/**
 * Lightweight unarchived file summary lookup (id, app, name, category) for
 * status-transition document requirement checks on timeline cards and server
 * actions without paying for key-directory or quarantine enrichment.
 */
export async function fetchApplicationFileSummaries(
	supabase: SupabaseClient,
	applicationIds: string[]
): Promise<ExistingApplicationFile[]> {
	if (applicationIds.length === 0) return [];
	const { data, error } = await supabase
		.schema('api')
		.from('file_metadata')
		.select('file_id, application_id, file_name, category')
		.in('application_id', applicationIds);

	if (error) {
		console.error('Failed to fetch application file summaries:', error);
		return [];
	}

	return (data ?? []).flatMap((row) => {
		const parsed = ApplicationFileSummarySchema.safeParse(row);
		return parsed.success ? [parsed.data] : [];
	});
}

/**
 * Fetches the applications backing the client vault sections. Leaner than the
 * full `IpApplication` row but carries `team_assigned` — the dropzone resolves
 * its auto-share recipients (team role + System Admins) from it.
 */
export async function fetchClientVaultApplications(
	supabase: SupabaseClient,
	clientId: string
): Promise<ClientVaultApplication[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('ip_applications')
		.select(
			`application_id, application_number, title_of_invention, status, filling_date,
			team_assigned, created_at, type_of_invention!left (id, name)`
		)
		.eq('client_id', clientId)
		.order('created_at', { ascending: false });

	if (error) {
		console.error('Failed to fetch client vault applications:', error);
		throw new Error('client_vault_applications.fetch_failed', { cause: error });
	}

	return (data ?? []).flatMap((row) => {
		const parsed = ClientVaultApplicationSchema.safeParse(row);
		if (parsed.success) return [parsed.data];
		console.warn(
			'Skipping malformed vault application row:',
			JSON.stringify(parsed.error.issues[0] ?? {})
		);
		return [];
	});
}

/**
 * Fetches the caller's own wrapped DEKs for the given files (RLS also
 * surfaces other users' grants on files the caller uploaded — those are
 * filtered out here by user id).
 */
export async function fetchMyFileDeks(
	supabase: SupabaseClient,
	fileIds: string[],
	userId: string
): Promise<FileDek[]> {
	if (fileIds.length === 0) return [];
	const { data, error } = await supabase
		.schema('api')
		.from('file_dek')
		.select('*')
		.in('file_id', fileIds)
		.eq('user_id', userId);

	if (error) {
		console.error('Failed to fetch file DEKs:', error);
		return [];
	}
	return (data ?? [])
		.map((row) => FileDekSchema.safeParse(row))
		.filter((r) => r.success)
		.map((r) => r.data);
}

/**
 * Fetches client profile folders with associated application assigned teams
 * and live folder statistics (application count, file count, storage used bytes).
 * Validates each returned row using Zod (`ClientProfileWithAppsSchema`), filtering
 * out any corrupt rows.
 */
export async function fetchClientFolders(
	supabase: SupabaseClient,
	params: FilesQueryParams = DEFAULT_PARAMS
): Promise<ClientFolderPage> {
	let clientQuery = supabase
		.schema('api')
		.from('client_profiles')
		.select(
			'client_id, is_individual, first_name, middle_name, last_name, email, mobile_number, nationality, company_name, company_address, created_at, updated_at, ip_applications(team_assigned)',
			{ count: 'exact' }
		);

	if (params.type === 'individual') clientQuery = clientQuery.eq('is_individual', true);
	if (params.type === 'company') clientQuery = clientQuery.eq('is_individual', false);

	const term = sanitizeSearchTerm(params.search);
	if (term) {
		const searchParts = [
			`first_name.ilike.%${term}%`,
			`last_name.ilike.%${term}%`,
			`company_name.ilike.%${term}%`,
			`email.ilike.%${term}%`,
			`mobile_number.ilike.%${term}%`
		];
		// client_id is uuid, so it cannot be used with ilike. Support exact
		// UUID searches without asking PostgreSQL to cast the column implicitly.
		if (z.uuid().safeParse(term).success) searchParts.push(`client_id.eq.${term}`);
		clientQuery = clientQuery.or(searchParts.join(','));
	}

	for (const { column, dir } of params.sorts) {
		if (column === 'name') {
			clientQuery = clientQuery
				.order('company_name', { ascending: dir === 'asc', nullsFirst: false })
				.order('first_name', { ascending: dir === 'asc', nullsFirst: false })
				.order('last_name', { ascending: dir === 'asc', nullsFirst: false });
		} else if (column === 'applications' || column === 'files' || column === 'storage_used') {
			// These are populated from the stats RPC below; keep the query ordered by
			// a stable database column while the server merges the derived values.
			continue;
		} else {
			clientQuery = clientQuery.order(column, { ascending: dir === 'asc', nullsFirst: false });
		}
	}
	if (!params.sorts.some((sort) => sort.column === 'created_at')) {
		clientQuery = clientQuery.order('created_at', { ascending: false });
	}

	const from = (params.page - 1) * PAGE_SIZE;
	clientQuery = clientQuery.range(from, from + PAGE_SIZE - 1);

	const [clientsRes, statsRes] = await Promise.all([
		clientQuery,
		supabase.schema('api').rpc('get_client_folder_stats')
	]);

	if (clientsRes.error) {
		console.error('Failed to fetch client folders:', clientsRes.error);
		throw new Error('files.fetch_failed', { cause: clientsRes.error });
	}

	const statsMap = new Map<
		string,
		{ applications_count: number; files_count: number; storage_used_bytes: number }
	>();
	if (!statsRes.error && Array.isArray(statsRes.data)) {
		for (const row of statsRes.data) {
			const parsed = ClientFolderStatsSchema.safeParse(row);
			if (parsed.success) {
				statsMap.set(parsed.data.client_id, {
					applications_count: Number(parsed.data.applications_count),
					files_count: Number(parsed.data.files_count),
					storage_used_bytes: Number(parsed.data.storage_used_bytes)
				});
			}
		}
	}

	let clients = (clientsRes.data ?? [])
		.map((row) => {
			const rowObj = row as Record<string, unknown>;
			const clientId = rowObj.client_id as string;
			const stats = statsMap.get(clientId);
			const fallbackAppCount = Array.isArray(rowObj.ip_applications)
				? rowObj.ip_applications.length
				: 0;

			const merged = {
				...rowObj,
				applications_count: stats?.applications_count ?? fallbackAppCount,
				files_count: stats?.files_count ?? 0,
				storage_used_bytes: stats?.storage_used_bytes ?? 0
			};
			return ClientProfileWithAppsSchema.safeParse(merged);
		})
		.filter((r): r is { success: true; data: ClientProfileWithApps } => r.success)
		.map((r) => r.data);

	// Derived folder metrics are merged on the server, so the browser only
	// receives the current page and never performs filtering/pagination.
	for (const sort of params.sorts.filter((item) =>
		['applications', 'files', 'storage_used'].includes(item.column)
	)) {
		const direction = sort.dir === 'asc' ? 1 : -1;
		clients = [...clients].sort((a, b) => {
			const key =
				sort.column === 'applications'
					? 'applications_count'
					: sort.column === 'files'
						? 'files_count'
						: 'storage_used_bytes';
			return (Number(a[key]) - Number(b[key])) * direction;
		});
	}

	const totalCount = clientsRes.count ?? 0;
	return { clients, totalCount, pageCount: Math.max(1, Math.ceil(totalCount / PAGE_SIZE)) };
}

/**
 * Calls `api.get_storage_metrics()` RPC to aggregate total storage size in bytes
 * and total active files count across active file metadata.
 */
export async function fetchStorageMetrics(supabase: SupabaseClient): Promise<StorageMetrics> {
	const { data, error } = await supabase.schema('api').rpc('get_storage_metrics');

	if (error) {
		console.error('Failed to fetch storage metrics:', error);
		return { storageSizeBytes: 0, totalFilesCount: 0 };
	}

	const parsed = StorageMetricsRpcSchema.safeParse(data);
	if (!parsed.success) {
		console.error('Storage metrics validation error:', parsed.error);
		return { storageSizeBytes: 0, totalFilesCount: 0 };
	}

	return {
		storageSizeBytes: Number(parsed.data.storage_size_bytes),
		totalFilesCount: Number(parsed.data.total_files_count)
	};
}

/**
 * Most recent storage-integrity scan run (any status) for the files-page
 * overview card. RLS gates api.file_integrity_scans on files.view — the same
 * permission the page itself requires. Returns null when no scan has run yet.
 */
export async function fetchLatestIntegrityScan(
	supabase: SupabaseClient
): Promise<FileIntegrityScan | null> {
	const { data, error } = await supabase
		.schema('api')
		.from('file_integrity_scans')
		.select('*')
		.order('started_at', { ascending: false })
		.limit(1)
		.maybeSingle();

	if (error) {
		console.error('Failed to fetch latest integrity scan:', error);
		return null;
	}
	if (!data) return null;

	const parsed = FileIntegrityScanSchema.safeParse(data);
	if (!parsed.success) {
		console.error('Latest integrity scan validation error:', parsed.error);
		return null;
	}
	return parsed.data;
}
