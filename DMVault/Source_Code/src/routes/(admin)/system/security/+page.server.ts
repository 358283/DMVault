import { isIP } from 'node:net';
import { error, fail } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { superValidate } from 'sveltekit-superforms';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { hasPermission } from '$lib/constants/permissions';
import { buildSnapshotOptions } from '$lib/features/backups/helpers';
import {
	CheckBackupFindingSchema,
	DismissFindingSchema,
	QuarantineFindingSchema,
	ReleaseFindingSchema,
	RestoreFindingSchema,
	UnblockIpSchema,
	type FileIntegrityBackupCheck
} from '$lib/features/security/types';
import { fetchBackupLogs } from '$lib/server/queries/backups';
import { fetchBlockedIpEntries } from '$lib/server/queries/blocked-ips';
import { fetchFileIntegrityFindings } from '$lib/server/queries/file-integrity';
import { invalidateBlockedIpCache } from '$lib/server/services/blocked-ip';
import { dispatchWorkflow } from '$lib/server/services/github-actions';
import { triggerIntegrityScan } from '$lib/server/services/integrity-scan';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission,
	verifyPermissions
} from '$lib/server/services/permissions';
import { normalizeIp } from '$lib/utils/ip';

export const load = (async ({ depends, locals: { supabase } }) => {
	depends('app:security');

	// 503 means "could not verify", 403 means "verified denial". RLS/RPC guards
	// remain the enforcement layer; this only chooses the page error.
	const check = await verifyPermissions(supabase);
	if (check.status === 'unavailable') error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);
	if (!hasPermission(check.permissions, 'security.view')) {
		error(403, 'You do not have permission to view the Security page.');
	}

	const canRestore =
		hasPermission(check.permissions, 'security.file_restore') &&
		hasPermission(check.permissions, 'system.backups');

	const [blocked, integrity] = await Promise.all([
		fetchBlockedIpEntries(supabase),
		fetchFileIntegrityFindings(supabase)
	]);

	// Snapshots are only needed by the restore picker; the backups RLS gate is
	// separate, so a failed read degrades to an empty picker.
	let backupSnapshots: ReturnType<typeof buildSnapshotOptions> = [];
	if (canRestore) {
		try {
			backupSnapshots = buildSnapshotOptions(await fetchBackupLogs(supabase));
		} catch (err) {
			console.error('Failed to load backup snapshots for the Security page:', err);
		}
	}

	return {
		entries: blocked.entries,
		loadError: blocked.error,
		findings: integrity.findings,
		findingsError: integrity.error,
		backupSnapshots,
		canUnban: hasPermission(check.permissions, 'security.ip_unban'),
		canQuarantine: hasPermission(check.permissions, 'security.file_quarantine'),
		canRestore,
		canResolve: hasPermission(check.permissions, 'security.file_resolve'),
		canRunScan: hasPermission(check.permissions, 'security.file_resolve'),
		canLiveCheck:
			hasPermission(check.permissions, 'files.download') &&
			hasPermission(check.permissions, 'files.view')
	};
}) satisfies PageServerLoad;

/** Normalizes `getClientAddress()` for the audit rows; null when unusable. */
function resolveActorIp(getClientAddress: () => string): string | null {
	try {
		const ip = normalizeIp(getClientAddress());
		return isIP(ip) === 0 ? null : ip;
	} catch {
		return null;
	}
}

function currentStatus(data: unknown): string | undefined {
	return (data as { current_status?: string } | null)?.current_status;
}

/** True when the folder is one of the completed snapshots visible to the caller. */
async function isKnownSnapshot(supabase: SupabaseClient, folder: string) {
	try {
		const logs = await fetchBackupLogs(supabase);
		return buildSnapshotOptions(logs).some((snapshot) => snapshot.folder === folder);
	} catch (err) {
		console.error('Failed to validate the backup snapshot:', err);
		return false;
	}
}

export const actions = {
	unblockIp: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const check = await verifyPermissions(supabase);
		if (check.status === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (!hasPermission(check.permissions, 'security.ip_unban')) {
			return fail(403, { message: 'You do not have permission to unblock IP addresses.' });
		}

		const { session } = await safeGetSession();
		if (!session) {
			return fail(401, { message: 'Your session has expired. Sign in again.' });
		}

		const form = await superValidate(request, zod(UnblockIpSchema));
		if (!form.valid) {
			return fail(400, { message: 'Invalid unblock request.' });
		}

		const actorIp = resolveActorIp(getClientAddress);
		if (!actorIp) {
			return fail(400, { message: 'Could not verify your IP address. Try again.' });
		}

		const { data, error: rpcError } = await supabase.schema('api').rpc('unblock_ip', {
			p_block_id: form.data.block_id,
			p_actor_ip: actorIp
		});

		if (rpcError) {
			console.error('Failed to unblock IP:', rpcError);
			return fail(500, { message: 'Failed to unblock IP address.' });
		}

		const status = (data as { status?: string } | null)?.status;
		switch (status) {
			case 'unblocked':
				invalidateBlockedIpCache();
				return { success: true, message: 'IP address unblocked.' };
			case 'not_found':
				return fail(404, { message: 'This blocked IP no longer exists.' });
			case 'actor_ip_unavailable':
				return fail(400, { message: 'Could not verify your IP address. Try again.' });
			default:
				console.error('Unexpected unblock_ip response:', data);
				return fail(500, { message: 'Failed to unblock IP address.' });
		}
	},

	quarantineFinding: async ({
		request,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const verdict = await verifyPermission(supabase, 'security.file_quarantine');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to quarantine files.' });
		}

		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Your session has expired. Sign in again.' });

		const form = await superValidate(request, zod(QuarantineFindingSchema));
		if (!form.valid)
			return fail(400, { message: 'A reason of at least 5 characters is required.' });

		const actorIp = resolveActorIp(getClientAddress);
		if (!actorIp) return fail(400, { message: 'Could not verify your IP address. Try again.' });

		const { data, error: rpcError } = await supabase.schema('api').rpc('quarantine_file_finding', {
			p_finding_id: form.data.finding_id,
			p_reason: form.data.reason,
			p_actor_ip: actorIp
		});
		if (rpcError) {
			console.error('Failed to quarantine finding:', rpcError);
			return fail(500, { message: 'Failed to quarantine the file.' });
		}

		switch ((data as { status?: string } | null)?.status) {
			case 'ok':
				return { success: true, message: 'File quarantined. Downloads and revisions are blocked.' };
			case 'not_found':
				return fail(404, { message: 'This finding no longer exists.' });
			case 'invalid_state':
				return fail(409, {
					message: `This finding is no longer open${currentStatus(data) ? ` (${currentStatus(data)})` : ''}. Refresh and try again.`
				});
			case 'actor_ip_unavailable':
				return fail(400, { message: 'Could not verify your IP address. Try again.' });
			default:
				console.error('Unexpected quarantine_file_finding response:', data);
				return fail(500, { message: 'Failed to quarantine the file.' });
		}
	},

	releaseFinding: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const verdict = await verifyPermission(supabase, 'security.file_quarantine');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to release quarantined files.' });
		}

		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Your session has expired. Sign in again.' });

		const form = await superValidate(request, zod(ReleaseFindingSchema));
		if (!form.valid) return fail(400, { message: 'A note of at least 5 characters is required.' });

		const actorIp = resolveActorIp(getClientAddress);
		if (!actorIp) return fail(400, { message: 'Could not verify your IP address. Try again.' });

		const { data, error: rpcError } = await supabase.schema('api').rpc('release_file_quarantine', {
			p_finding_id: form.data.finding_id,
			p_note: form.data.note,
			p_actor_ip: actorIp
		});
		if (rpcError) {
			console.error('Failed to release finding:', rpcError);
			return fail(500, { message: 'Failed to release the file from quarantine.' });
		}

		switch ((data as { status?: string } | null)?.status) {
			case 'ok':
				return { success: true, message: 'Quarantine lifted. The finding remains open.' };
			case 'not_found':
				return fail(404, { message: 'This finding no longer exists.' });
			case 'invalid_state':
				return fail(409, { message: 'This finding is not currently quarantined.' });
			case 'actor_ip_unavailable':
				return fail(400, { message: 'Could not verify your IP address. Try again.' });
			default:
				console.error('Unexpected release_file_quarantine response:', data);
				return fail(500, { message: 'Failed to release the file from quarantine.' });
		}
	},

	dismissFinding: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const verdict = await verifyPermission(supabase, 'security.file_resolve');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to resolve findings.' });
		}

		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Your session has expired. Sign in again.' });

		const form = await superValidate(request, zod(DismissFindingSchema));
		if (!form.valid) return fail(400, { message: 'A note of at least 10 characters is required.' });

		const actorIp = resolveActorIp(getClientAddress);
		if (!actorIp) return fail(400, { message: 'Could not verify your IP address. Try again.' });

		const { data, error: rpcError } = await supabase.schema('api').rpc('dismiss_file_finding', {
			p_finding_id: form.data.finding_id,
			p_note: form.data.note,
			p_actor_ip: actorIp
		});
		if (rpcError) {
			console.error('Failed to dismiss finding:', rpcError);
			return fail(500, { message: 'Failed to dismiss the finding.' });
		}

		switch ((data as { status?: string } | null)?.status) {
			case 'ok':
				return {
					success: true,
					message: 'Finding dismissed. A later scan will reopen it if the issue persists.'
				};
			case 'not_found':
				return fail(404, { message: 'This finding no longer exists.' });
			case 'invalid_note':
				return fail(400, { message: 'A note of at least 10 characters is required.' });
			case 'invalid_state':
				return fail(409, { message: 'This finding can no longer be dismissed.' });
			case 'actor_ip_unavailable':
				return fail(400, { message: 'Could not verify your IP address. Try again.' });
			default:
				console.error('Unexpected dismiss_file_finding response:', data);
				return fail(500, { message: 'Failed to dismiss the finding.' });
		}
	},

	checkBackup: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const check = await verifyPermissions(supabase);
		if (check.status === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (
			!hasPermission(check.permissions, 'security.file_restore') ||
			!hasPermission(check.permissions, 'system.backups')
		) {
			return fail(403, { message: 'You do not have permission to check backup snapshots.' });
		}

		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Your session has expired. Sign in again.' });

		const form = await superValidate(request, zod(CheckBackupFindingSchema));
		if (!form.valid) return fail(400, { message: 'Select a valid backup snapshot.' });

		const actorIp = resolveActorIp(getClientAddress);
		if (!actorIp) return fail(400, { message: 'Could not verify your IP address. Try again.' });

		if (!(await isKnownSnapshot(supabase, form.data.backup_folder))) {
			return fail(400, { message: 'That backup snapshot is not available.' });
		}

		const { data: finding, error: findingError } = await supabase
			.schema('api')
			.from('file_integrity_findings')
			.select('finding_id, file_id, file_name, version, storage_path, expected_hash')
			.eq('finding_id', form.data.finding_id)
			.maybeSingle();

		if (findingError) {
			console.error('Failed to read the finding for a backup check:', findingError);
			return fail(500, { message: 'Failed to read the finding.' });
		}
		if (!finding) return fail(404, { message: 'This finding no longer exists.' });

		const row = finding as {
			finding_id: string;
			file_id: string | null;
			file_name: string;
			version: number;
			storage_path: string;
			expected_hash: string | null;
		};

		if (!row.file_id || !row.expected_hash) {
			return fail(400, {
				message: 'This finding has no file path or expected hash to compare.'
			});
		}

		try {
			await dispatchWorkflow('restore-file.yml', {
				mode: 'check',
				backup_folder: form.data.backup_folder,
				file_id: row.file_id,
				file_name: row.file_name,
				version: String(row.version),
				storage_path: row.storage_path,
				expected_hash: row.expected_hash,
				finding_id: form.data.finding_id,
				actor_id: session.user.id,
				actor_ip: actorIp
			});
		} catch (err) {
			console.error('Failed to dispatch the backup check workflow:', err);
			return fail(500, {
				message: err instanceof Error ? err.message : 'Failed to start the backup snapshot check.'
			});
		}

		return {
			success: true,
			message: 'Backup check started. The result appears here in a few seconds.'
		};
	},

	restoreFinding: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const check = await verifyPermissions(supabase);
		if (check.status === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (
			!hasPermission(check.permissions, 'security.file_restore') ||
			!hasPermission(check.permissions, 'system.backups')
		) {
			return fail(403, { message: 'You do not have permission to restore files from backup.' });
		}

		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Your session has expired. Sign in again.' });

		const form = await superValidate(request, zod(RestoreFindingSchema));
		if (!form.valid) return fail(400, { message: 'Select a valid backup snapshot.' });

		const actorIp = resolveActorIp(getClientAddress);
		if (!actorIp) return fail(400, { message: 'Could not verify your IP address. Try again.' });

		if (!(await isKnownSnapshot(supabase, form.data.backup_folder))) {
			return fail(400, { message: 'That backup snapshot is not available.' });
		}

		// The client may only pick a snapshot; the path/hash always come from
		// the finding in the RPC response.
		const { data: latestCheck, error: checkError } = await supabase
			.schema('api')
			.from('file_integrity_backup_checks')
			.select('*')
			.eq('finding_id', form.data.finding_id)
			.eq('backup_folder', form.data.backup_folder)
			.order('checked_at', { ascending: false })
			.limit(1)
			.maybeSingle();

		if (checkError) {
			console.error('Failed to read the backup check:', checkError);
			return fail(500, { message: 'Failed to verify the backup snapshot.' });
		}
		if (!latestCheck || (latestCheck as FileIntegrityBackupCheck).matches_expected !== true) {
			return fail(400, {
				message: 'Run a successful backup check for this snapshot before restoring.'
			});
		}

		const { data, error: rpcError } = await supabase.schema('api').rpc('mark_finding_restoring', {
			p_finding_id: form.data.finding_id,
			p_backup_folder: form.data.backup_folder,
			p_actor_ip: actorIp
		});
		if (rpcError) {
			console.error('Failed to mark finding restoring:', rpcError);
			return fail(500, { message: 'Failed to start the file restore.' });
		}

		const result = data as {
			status?: string;
			current_status?: string;
			file_id?: string;
			file_name?: string;
			version?: number;
			storage_path?: string;
			expected_hash?: string;
		} | null;

		switch (result?.status) {
			case 'ok':
				break;
			case 'not_found':
				return fail(404, { message: 'This finding no longer exists.' });
			case 'invalid_state':
				return fail(409, {
					message: `This finding cannot be restored${result.current_status ? ` while ${result.current_status}` : ''}. Refresh and try again.`
				});
			case 'invalid_folder':
				return fail(400, { message: 'Select a valid backup snapshot.' });
			case 'missing_baseline':
				return fail(400, {
					message: 'This finding has no file path or expected hash to restore from.'
				});
			case 'actor_ip_unavailable':
				return fail(400, { message: 'Could not verify your IP address. Try again.' });
			default: {
				console.error('Unexpected mark_finding_restoring response:', data);
				return fail(500, { message: 'Failed to start the file restore.' });
			}
		}

		if (!result.file_id || !result.storage_path || !result.expected_hash) {
			return fail(500, { message: 'The restore request is missing file details.' });
		}

		try {
			await dispatchWorkflow('restore-file.yml', {
				mode: 'restore',
				backup_folder: form.data.backup_folder,
				file_id: result.file_id,
				file_name: result.file_name ?? '',
				version: String(result.version ?? ''),
				storage_path: result.storage_path,
				expected_hash: result.expected_hash,
				finding_id: form.data.finding_id,
				actor_id: session.user.id,
				actor_ip: actorIp
			});
		} catch (err) {
			console.error('Failed to dispatch file restore workflow:', err);
			await supabase.schema('api').rpc('revert_finding_restore', {
				p_finding_id: form.data.finding_id,
				p_error: err instanceof Error ? err.message : 'Failed to dispatch the restore workflow.',
				p_actor_ip: actorIp
			});
			return fail(500, {
				message:
					err instanceof Error ? err.message : 'Failed to dispatch the file restore workflow.'
			});
		}

		return {
			success: true,
			message:
				'Restore started. The finding resolves automatically after the restored blob is verified.'
		};
	},

	runScanNow: async ({ locals: { supabase, safeGetSession }, getClientAddress }) => {
		const verdict = await verifyPermission(supabase, 'security.file_resolve');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to run integrity scans.' });
		}

		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Your session has expired. Sign in again.' });

		const actorIp = resolveActorIp(getClientAddress);
		if (!actorIp) return fail(400, { message: 'Could not verify your IP address. Try again.' });

		const result = await triggerIntegrityScan(supabase, {
			actorId: session.user.id,
			actorEmail: session.user.email,
			ipAddress: actorIp
		});

		if (result.status === 'already_running') {
			return fail(429, {
				message: 'An integrity scan is already in progress. Check back shortly.'
			});
		}
		if (result.status === 'dispatch_failed') {
			return fail(500, {
				message:
					result.error instanceof Error
						? result.error.message
						: 'Failed to trigger the integrity scan.'
			});
		}

		return {
			success: true,
			message: 'Integrity scan dispatched. Findings appear here when it finishes.'
		};
	}
} satisfies Actions;
