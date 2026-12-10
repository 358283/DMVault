import type { SupabaseClient } from '@supabase/supabase-js';
import type { ArchiveKind } from '$lib/features/archive/types';

/**
 * Permanent-deletion service for archived items. Shared by the manual
 * "Delete Permanently" action (archive.purge-gated) and the daily cron purge.
 *
 * Always call with the SERVER-SIDE SERVICE CLIENT: hard deletes go through
 * the api.archived_* views, which are granted to service_role only.
 *
 * Deletion order respects the RESTRICT foreign keys — files → applications →
 * clients. file_dek / file_ledger rows and application_tasks are removed by
 * their ON DELETE CASCADE constraints. Encrypted blobs in the
 * `application-files` bucket (`{file_id}/{version}` objects) are removed
 * explicitly before the metadata rows disappear.
 */

export interface PurgeSummary {
	clients: number;
	applications: number;
	files: number;
	/** Blobs removed from the application-files bucket. */
	storageBlobs: number;
	/** Non-fatal storage removal failures (rows already deleted by then). */
	storageErrors: string[];
}

function emptySummary(): PurgeSummary {
	return { clients: 0, applications: 0, files: 0, storageBlobs: 0, storageErrors: [] };
}

/** Removes every stored version of a file from the application-files bucket. */
async function removeFileBlobs(
	supabase: SupabaseClient,
	fileIds: string[],
	summary: PurgeSummary
): Promise<void> {
	for (const fileId of fileIds) {
		const { data: objects, error: listError } = await supabase.storage
			.from('application-files')
			.list(fileId);
		if (listError) {
			summary.storageErrors.push(`list ${fileId}: ${listError.message}`);
			continue;
		}
		if (!objects || objects.length === 0) continue;
		const paths = objects.map((o) => `${fileId}/${o.name}`);
		const { error: removeError } = await supabase.storage.from('application-files').remove(paths);
		if (removeError) {
			summary.storageErrors.push(`remove ${fileId}: ${removeError.message}`);
		} else {
			summary.storageBlobs += paths.length;
		}
	}
}

/** Hard-deletes archived file rows (metadata; dek/ledger cascade). */
async function deleteFileRows(supabase: SupabaseClient, fileIds: string[]): Promise<number> {
	if (fileIds.length === 0) return 0;
	const { error } = await supabase
		.schema('api')
		.from('archived_file_metadata')
		.delete()
		.in('file_id', fileIds);
	if (error) throw new Error(`Failed to delete file rows: ${error.message}`);
	return fileIds.length;
}

/** Hard-deletes archived application rows (application_tasks cascade). */
async function deleteApplicationRows(
	supabase: SupabaseClient,
	applicationIds: string[]
): Promise<number> {
	if (applicationIds.length === 0) return 0;
	const { error } = await supabase
		.schema('api')
		.from('archived_ip_applications')
		.delete()
		.in('application_id', applicationIds);
	if (error) throw new Error(`Failed to delete application rows: ${error.message}`);
	return applicationIds.length;
}

/**
 * Permanently deletes one archived item plus its archived descendants
 * (client → archived applications → their archived files). Refuses to run
 * when an ACTIVE child still references the item — the RESTRICT FK would
 * fail anyway, but the explicit check produces a readable error.
 */
export async function permanentlyDeleteArchivedItem(
	supabase: SupabaseClient,
	kind: ArchiveKind,
	id: string
): Promise<PurgeSummary> {
	const summary = emptySummary();
	let fileIds: string[] = [];
	let applicationIds: string[] = [];
	let clientIds: string[] = [];

	if (kind === 'file') {
		fileIds = [id];
	} else if (kind === 'application') {
		// Block on active files under this application.
		const { count: activeFiles } = await supabase
			.schema('api')
			.from('file_metadata')
			.select('file_id', { count: 'exact', head: true })
			.eq('application_id', id);
		if ((activeFiles ?? 0) > 0) {
			throw new Error(
				'This application still has active files. Archive or remove them before purging.'
			);
		}
		const { data: files, error } = await supabase
			.schema('api')
			.from('archived_file_metadata')
			.select('file_id')
			.eq('application_id', id);
		if (error) throw new Error(error.message);
		fileIds = (files ?? []).map((f: { file_id: string }) => f.file_id);
		applicationIds = [id];
	} else {
		// client — block on active applications.
		const { count: activeApps } = await supabase
			.schema('api')
			.from('ip_applications')
			.select('application_id', { count: 'exact', head: true })
			.eq('client_id', id);
		if ((activeApps ?? 0) > 0) {
			throw new Error(
				'This client still has active applications. Archive them before purging the client.'
			);
		}
		const { data: apps, error: appsError } = await supabase
			.schema('api')
			.from('archived_ip_applications')
			.select('application_id')
			.eq('client_id', id);
		if (appsError) throw new Error(appsError.message);
		applicationIds = (apps ?? []).map((a: { application_id: string }) => a.application_id);

		if (applicationIds.length > 0) {
			const { data: files, error: filesError } = await supabase
				.schema('api')
				.from('archived_file_metadata')
				.select('file_id')
				.in('application_id', applicationIds);
			if (filesError) throw new Error(filesError.message);
			fileIds = (files ?? []).map((f: { file_id: string }) => f.file_id);
		}
		clientIds = [id];
	}

	await removeFileBlobs(supabase, fileIds, summary);
	summary.files = await deleteFileRows(supabase, fileIds);
	summary.applications = await deleteApplicationRows(supabase, applicationIds);
	if (clientIds.length > 0) {
		const { error } = await supabase
			.schema('api')
			.from('archived_client_profiles')
			.delete()
			.in('client_id', clientIds);
		if (error) throw new Error(`Failed to delete client rows: ${error.message}`);
		summary.clients = clientIds.length;
	}
	return summary;
}

/**
 * Cron path: purges every item archived before `cutoffIso`. Skips parents
 * that still reference remaining children (RESTRICT FK) — they become
 * eligible on a later run once their descendants are purged.
 */
export async function purgeExpiredArchivedItems(
	supabase: SupabaseClient,
	cutoffIso: string
): Promise<PurgeSummary> {
	const summary = emptySummary();

	// 1. Expired files (files never block anything).
	const { data: expiredFiles, error: filesError } = await supabase
		.schema('api')
		.from('archived_file_metadata')
		.select('file_id')
		.lt('archived_at', cutoffIso);
	if (filesError) throw new Error(filesError.message);
	const fileIds = (expiredFiles ?? []).map((f: { file_id: string }) => f.file_id);
	await removeFileBlobs(supabase, fileIds, summary);
	summary.files = await deleteFileRows(supabase, fileIds);

	// 2. Expired applications with no remaining files.
	const { data: expiredApps, error: appsError } = await supabase
		.schema('api')
		.from('archived_ip_applications')
		.select('application_id')
		.lt('archived_at', cutoffIso);
	if (appsError) throw new Error(appsError.message);
	const appIds = (expiredApps ?? []).map((a: { application_id: string }) => a.application_id);
	const deletableAppIds: string[] = [];
	for (const appId of appIds) {
		const { count } = await supabase
			.schema('api')
			.from('archived_file_metadata')
			.select('file_id', { count: 'exact', head: true })
			.eq('application_id', appId);
		const { count: activeCount } = await supabase
			.schema('api')
			.from('file_metadata')
			.select('file_id', { count: 'exact', head: true })
			.eq('application_id', appId);
		if ((count ?? 0) === 0 && (activeCount ?? 0) === 0) deletableAppIds.push(appId);
	}
	summary.applications = await deleteApplicationRows(supabase, deletableAppIds);

	// 3. Expired clients with no remaining applications.
	const { data: expiredClients, error: clientsError } = await supabase
		.schema('api')
		.from('archived_client_profiles')
		.select('client_id')
		.lt('archived_at', cutoffIso);
	if (clientsError) throw new Error(clientsError.message);
	const clientIds = (expiredClients ?? []).map((c: { client_id: string }) => c.client_id);
	const deletableClientIds: string[] = [];
	for (const clientId of clientIds) {
		const { count: archivedApps } = await supabase
			.schema('api')
			.from('archived_ip_applications')
			.select('application_id', { count: 'exact', head: true })
			.eq('client_id', clientId);
		const { count: activeApps } = await supabase
			.schema('api')
			.from('ip_applications')
			.select('application_id', { count: 'exact', head: true })
			.eq('client_id', clientId);
		if ((archivedApps ?? 0) === 0 && (activeApps ?? 0) === 0) deletableClientIds.push(clientId);
	}
	if (deletableClientIds.length > 0) {
		const { error } = await supabase
			.schema('api')
			.from('archived_client_profiles')
			.delete()
			.in('client_id', deletableClientIds);
		if (error) throw new Error(`Failed to delete client rows: ${error.message}`);
		summary.clients = deletableClientIds.length;
	}

	return summary;
}

/** Counts of archived items expiring within `withinDays` days (for digests). */
export async function countExpiringItems(
	supabase: SupabaseClient,
	withinDays: number
): Promise<{ clients: number; applications: number; files: number }> {
	// Expiring soon = archived long enough ago that retention ends within
	// `withinDays`, but not yet purge-eligible.
	const now = Date.now();
	const retentionMs = 30 * 24 * 60 * 60 * 1000;
	const soonBoundary = new Date(now - (retentionMs - withinDays * 24 * 60 * 60 * 1000));
	const purgeBoundary = new Date(now - retentionMs);

	async function countView(view: string): Promise<number> {
		const { count, error } = await supabase
			.schema('api')
			.from(view)
			.select('*', { count: 'exact', head: true })
			.lt('archived_at', soonBoundary.toISOString())
			.gte('archived_at', purgeBoundary.toISOString());
		if (error) throw new Error(error.message);
		return count ?? 0;
	}

	const [clients, applications, files] = await Promise.all([
		countView('archived_client_profiles'),
		countView('archived_ip_applications'),
		countView('archived_file_metadata')
	]);
	return { clients, applications, files };
}
