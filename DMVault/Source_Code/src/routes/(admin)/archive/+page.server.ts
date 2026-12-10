import type { Actions, PageServerLoad } from './$types';
import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import {
	fetchArchivedItems,
	parseArchiveQuery,
	restoreArchivedItems
} from '$lib/server/queries/archive';
import { permanentlyDeleteArchivedItem } from '$lib/server/services/archive-purge';
import { createServiceClient } from '$lib/server/supabase/admin';
import { hasPermission } from '$lib/constants/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission,
	verifyPermissions
} from '$lib/server/services/permissions';
import { formatName } from '$lib/utils/formatter';
import {
	countArchiveCategories,
	filterArchivedItems,
	flattenArchivedItems,
	sortArchivedItems
} from '$lib/features/archive/helpers';
import {
	ARCHIVE_KIND_LABELS,
	ARCHIVE_PAGE_SIZE,
	EXPIRING_SOON_DAYS,
	type ArchiveKind
} from '$lib/features/archive/types';

const RESTORE_PERMISSION: Record<
	ArchiveKind,
	'clients.archive' | 'applications.archive' | 'files.archive'
> = {
	client: 'clients.archive',
	application: 'applications.archive',
	file: 'files.archive'
};

const RestoreItemSchema = z.object({
	kind: z.enum(['client', 'application', 'file']),
	id: z.string().uuid()
});

const RestorePayloadSchema = z.array(RestoreItemSchema).min(1).max(200);

const PurgePayloadSchema = z.object({
	kind: z.enum(['client', 'application', 'file']),
	id: z.string().uuid(),
	confirmation: z.literal('DELETE')
});

export const load = (async ({ url, depends, locals: { supabase } }) => {
	depends('db:archived-items');

	const check = await verifyPermissions(supabase);
	if (check.status === 'unavailable') throw error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);
	const perms = check.permissions;

	const canView =
		hasPermission(perms, 'clients.archive') ||
		hasPermission(perms, 'applications.archive') ||
		hasPermission(perms, 'files.archive');
	if (!canView) {
		throw error(403, 'You do not have permission to view archived items.');
	}

	const query = parseArchiveQuery(url.searchParams);
	const canPurge = hasPermission(perms, 'archive.purge');
	const filters = { search: query.search, category: query.category, sorts: query.sorts };

	try {
		const payload = await fetchArchivedItems(supabase);
		const allItems = flattenArchivedItems(payload);
		const filtered = sortArchivedItems(filterArchivedItems(allItems, query), query.sorts);

		const totalCount = filtered.length;
		const pageCount = Math.max(1, Math.ceil(totalCount / ARCHIVE_PAGE_SIZE));
		const page = Math.min(query.page, pageCount);

		return {
			items: filtered.slice((page - 1) * ARCHIVE_PAGE_SIZE, page * ARCHIVE_PAGE_SIZE),
			// Everything else on the page (select-all across pages, batch restore
			// dependency resolution, purge cascade preview) needs the full set.
			allItems,
			pagination: { page, pageCount, totalCount, pageSize: ARCHIVE_PAGE_SIZE },
			filters,
			categoryCounts: countArchiveCategories(allItems),
			expiringItems: allItems.filter((item) => item.daysRemaining <= EXPIRING_SOON_DAYS),
			totalArchived: allItems.length,
			canPurge,
			loadError: null
		};
	} catch (err) {
		console.error('Archived items load error:', err);
		return {
			items: [],
			allItems: [],
			pagination: { page: 1, pageCount: 1, totalCount: 0, pageSize: ARCHIVE_PAGE_SIZE },
			filters,
			categoryCounts: countArchiveCategories([]),
			expiringItems: [],
			totalArchived: 0,
			canPurge,
			loadError:
				'We encountered an error while fetching archived items. Please refresh the page or try again later.'
		};
	}
}) satisfies PageServerLoad;

export const actions = {
	restoreItems: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { restoreError: 'Unauthorized.' });

		const formData = await request.formData();
		let items: z.infer<typeof RestorePayloadSchema>;
		try {
			items = RestorePayloadSchema.parse(JSON.parse(String(formData.get('items') ?? '')));
		} catch {
			return fail(400, { restoreError: 'Invalid restore payload.' });
		}

		const check = await verifyPermissions(supabase);
		if (check.status === 'unavailable') {
			return fail(503, { restoreError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		const perms = check.permissions;

		// Pre-filter by the caller's permissions; the RPC re-checks per item.
		const allowed = items.filter((item) => hasPermission(perms, RESTORE_PERMISSION[item.kind]));
		if (allowed.length === 0) {
			return fail(403, { restoreError: 'You do not have permission to restore these items.' });
		}

		let outcomes;
		try {
			outcomes = await restoreArchivedItems(supabase, allowed);
		} catch (err) {
			console.error('Restore archived items error:', err);
			return fail(500, { restoreError: 'Failed to restore items. Please try again.' });
		}

		const restored = outcomes.filter((o) => o.restored);
		if (restored.length > 0) {
			// Restored rows are visible through the active api views again - resolve
			// display names server-side for the audit trail.
			const names = await resolveItemNames(supabase, restored);

			const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');
			const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
			const actorName = profile
				? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
				: (session.user.email ?? 'Unknown');

			let ipAddress = getClientAddress();
			if (ipAddress === '::1') ipAddress = '127.0.0.1';

			for (const outcome of restored) {
				const label = ARCHIVE_KIND_LABELS[outcome.kind];
				// Cascade-restored files carry their name from the RPC (the actor may
				// not be able to read the row through RLS); payload rows resolve via
				// the post-restore lookup above.
				const name = outcome.name ?? names.get(`${outcome.kind}:${outcome.id}`);
				await insertAuditLog(supabase, {
					actorId: session.user.id,
					details: `${actorName} restored ${label.toLowerCase()} ${outcome.id}${name ? ` (${name})` : ''}`,
					severityLevel: 'notice',
					ipAddress,
					eventType: `Restored ${label}`
				});
			}
		}

		return { restoreOutcomes: outcomes };
	},

	deletePermanently: async ({
		request,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { purgeError: 'Unauthorized.' });

		const formData = await request.formData();
		const parsed = PurgePayloadSchema.safeParse({
			kind: formData.get('kind'),
			id: formData.get('id'),
			confirmation: formData.get('confirmation')
		});
		if (!parsed.success) {
			return fail(400, { purgeError: 'Type DELETE to confirm permanent deletion.' });
		}
		const { kind, id } = parsed.data;

		const verdict = await verifyPermission(supabase, 'archive.purge');
		if (verdict === 'unavailable') {
			return fail(503, { purgeError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { purgeError: 'You do not have permission to permanently delete items.' });
		}

		const service = createServiceClient();

		// Resolve a display name for the audit trail before the row disappears.
		const name = await resolveArchivedName(service, kind, id);
		if (name === null) {
			return fail(404, { purgeError: 'Archived item not found (or already purged).' });
		}

		try {
			const summary = await permanentlyDeleteArchivedItem(service, kind, id);
			if (summary.storageErrors.length > 0) {
				console.error('Purge storage errors:', summary.storageErrors);
			}

			const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');
			const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
			const actorName = profile
				? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
				: (session.user.email ?? 'Unknown');

			let ipAddress = getClientAddress();
			if (ipAddress === '::1') ipAddress = '127.0.0.1';

			const cascade =
				summary.applications > 0 || summary.files > 0
					? `, cascade: ${summary.applications} application(s), ${summary.files} file(s)`
					: '';
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actorName} permanently deleted archived ${ARCHIVE_KIND_LABELS[kind].toLowerCase()} ${id} (${name})${cascade}`,
				severityLevel: 'danger',
				ipAddress,
				eventType: `Permanently Deleted ${ARCHIVE_KIND_LABELS[kind]}`
			});

			return { purgeSuccess: true, purgedKind: kind, purgedName: name };
		} catch (err) {
			console.error('Permanent delete error:', err);
			return fail(500, {
				purgeError: err instanceof Error ? err.message : 'Failed to permanently delete item.'
			});
		}
	}
} satisfies Actions;

type RestoredRef = { kind: ArchiveKind; id: string };

/** Batched display-name lookups for freshly restored items (server-side). */
async function resolveItemNames(
	supabase: Parameters<typeof restoreArchivedItems>[0],
	restored: RestoredRef[]
): Promise<Map<string, string>> {
	const names = new Map<string, string>();
	const clientIds = restored.filter((r) => r.kind === 'client').map((r) => r.id);
	const appIds = restored.filter((r) => r.kind === 'application').map((r) => r.id);
	const fileIds = restored.filter((r) => r.kind === 'file').map((r) => r.id);

	if (clientIds.length > 0) {
		const { data } = await supabase
			.schema('api')
			.from('client_profiles')
			.select('client_id, is_individual, first_name, last_name, company_name')
			.in('client_id', clientIds);
		for (const row of data ?? []) {
			const name =
				!row.is_individual && row.company_name
					? row.company_name
					: [row.first_name, row.last_name].filter(Boolean).join(' ');
			names.set(`client:${row.client_id}`, name || 'Unknown Client');
		}
	}
	if (appIds.length > 0) {
		const { data } = await supabase
			.schema('api')
			.from('ip_applications')
			.select('application_id, title_of_invention')
			.in('application_id', appIds);
		for (const row of data ?? []) {
			names.set(`application:${row.application_id}`, row.title_of_invention ?? 'Untitled');
		}
	}
	if (fileIds.length > 0) {
		const { data } = await supabase
			.schema('api')
			.from('file_metadata')
			.select('file_id, file_name')
			.in('file_id', fileIds);
		for (const row of data ?? []) {
			names.set(`file:${row.file_id}`, row.file_name);
		}
	}
	return names;
}

/** Display-name lookup inside the archived views (pre-delete). */
async function resolveArchivedName(
	service: ReturnType<typeof createServiceClient>,
	kind: ArchiveKind,
	id: string
): Promise<string | null> {
	if (kind === 'client') {
		const { data } = await service
			.schema('api')
			.from('archived_client_profiles')
			.select('is_individual, first_name, last_name, company_name')
			.eq('client_id', id)
			.maybeSingle();
		if (!data) return null;
		return !data.is_individual && data.company_name
			? data.company_name
			: [data.first_name, data.last_name].filter(Boolean).join(' ') || 'Unknown Client';
	}
	if (kind === 'application') {
		const { data } = await service
			.schema('api')
			.from('archived_ip_applications')
			.select('title_of_invention')
			.eq('application_id', id)
			.maybeSingle();
		return data ? (data.title_of_invention ?? 'Untitled Application') : null;
	}
	const { data } = await service
		.schema('api')
		.from('archived_file_metadata')
		.select('file_name')
		.eq('file_id', id)
		.maybeSingle();
	return data ? data.file_name : null;
}
