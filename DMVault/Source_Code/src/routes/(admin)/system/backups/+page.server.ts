import { error, fail } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Actions, PageServerLoad } from './$types';
import { hasPermission } from '$lib/constants/permissions';
import { buildSnapshotOptions, computeScheduleChanges } from '$lib/features/backups/helpers';
import { BACKUP_FOLDER_PATTERN, UpdateBackupScheduleSchema } from '$lib/features/backups/types';
import {
	fetchBackupLogPage,
	fetchBackupLogs,
	fetchBackupSchedule,
	parseBackupLogQuery
} from '$lib/server/queries/backups';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { dispatchWorkflow } from '$lib/server/services/github-actions';
import { formatName } from '$lib/utils/formatter';

export const load = (async ({ url, depends, parent, locals: { supabase } }) => {
	depends('app:backups');

	const { permissions } = await parent();

	// Page-level gate, RLS independently enforces the same rule on every read.
	if (!hasPermission(permissions, 'system.backups')) {
		error(403, 'You do not have access to backup settings.');
	}

	const query = parseBackupLogQuery(url.searchParams);
	const [logPage, recentLogs, schedule] = await Promise.all([
		fetchBackupLogPage(supabase, query),
		// Health banner, active-job polling, and restore targets span the whole
		// recent history, not just the page currently on screen.
		fetchBackupLogs(supabase),
		fetchBackupSchedule(supabase)
	]);

	if (!schedule) error(500, 'Backup schedule is not configured yet.');

	return {
		logs: logPage.logs,
		pagination: {
			page: query.page,
			pageSize: query.pageSize,
			pageCount: logPage.pageCount,
			totalCount: logPage.totalCount
		},
		latestLog: recentLogs[0] ?? null,
		hasActiveJob: recentLogs.some((log) => log.status === 'pending' || log.status === 'running'),
		snapshots: buildSnapshotOptions(recentLogs),
		schedule,
		canManage: hasPermission(permissions, 'settings.company')
	};
}) satisfies PageServerLoad;

/** Display name of the acting user, for audit details. */
async function resolveActorName(
	supabase: SupabaseClient,
	email: string | undefined
): Promise<string> {
	const { data: actorRows } = await supabase.schema('api').rpc('get_my_profile');
	const actor = Array.isArray(actorRows) ? actorRows[0] : actorRows;
	return actor
		? formatName(actor.first_name ?? '', actor.middle_name, actor.last_name ?? '')
		: (email ?? 'Unknown');
}

/** Normalizes the client IP for audit rows. */
function clientIp(getClientAddress: () => string): string {
	const ip = getClientAddress();
	return ip === '::1' ? '127.0.0.1' : ip;
}

export const actions = {
	/**
	 * Triggers a manual backup: registers a pending log row, then dispatches
	 * backup.yml. Manual runs bypass the schedule gate in the workflow.
	 */
	triggerBackup: async ({ locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized' });
		const verdict = await verifyPermission(supabase, 'settings.company');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'Only System Admins can run backups.' });
		}

		// Rate limit: one pending/running job within the last 15 minutes.
		const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
		const { data: activeBackups, error: activeCheckError } = await supabase
			.schema('api')
			.from('backup_logs')
			.select('id')
			.in('status', ['pending', 'running'])
			.gt('created_at', fifteenMinutesAgo);

		if (activeCheckError) {
			console.error('Active backup check error:', activeCheckError);
		}

		if (activeBackups && activeBackups.length > 0) {
			return fail(429, {
				message: 'A backup is already in progress or was recently triggered. Please wait.'
			});
		}

		const { data: logEntry, error: dbError } = await supabase
			.schema('api')
			.from('backup_logs')
			.insert({
				backup_type: 'manual',
				status: 'pending',
				triggered_by: session.user.id
			})
			.select()
			.single();

		if (dbError || !logEntry) {
			console.error('Failed to create backup log entry:', dbError);
			return fail(500, { message: 'Failed to initialize the backup log entry.' });
		}

		try {
			await dispatchWorkflow('backup.yml', { log_id: logEntry.id });
		} catch (err: unknown) {
			console.error('Failed to dispatch GitHub backup workflow:', err);
			await supabase
				.schema('api')
				.from('backup_logs')
				.update({
					status: 'failed',
					error_message: err instanceof Error ? err.message : 'GitHub trigger failed',
					completed_at: new Date().toISOString()
				})
				.eq('id', logEntry.id);

			return fail(500, {
				message: err instanceof Error ? err.message : 'Failed to initiate backup execution.'
			});
		}

		const actorName = await resolveActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Triggered a Manual Backup`,
			severityLevel: 'notice',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Triggered Manual Backup'
		});

		return { success: true };
	},

	/**
	 * Triggers a point-in-time recovery restore by dispatching restore.yml with
	 * the selected R2 snapshot folder.
	 */
	triggerRecovery: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized' });
		const verdict = await verifyPermission(supabase, 'settings.company');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'Only System Admins can run a restore.' });
		}

		const formData = await request.formData();
		const backupFolder = String(formData.get('backupFolder') ?? '');
		const includeStorage =
			String(formData.get('includeStorage') ?? '') === 'true' ? 'true' : 'false';

		if (!BACKUP_FOLDER_PATTERN.test(backupFolder)) {
			return fail(400, { message: 'A valid backup snapshot selection is required.' });
		}

		try {
			await dispatchWorkflow('restore.yml', {
				backup_folder: backupFolder,
				include_storage: includeStorage
			});
		} catch (err: unknown) {
			console.error('Failed to trigger restore workflow:', err);
			return fail(500, {
				message: err instanceof Error ? err.message : 'Failed to initiate system recovery.'
			});
		}

		const actorName = await resolveActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Triggered a System Restore to snapshot ${backupFolder} (storage metadata: ${includeStorage})`,
			severityLevel: 'danger',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Triggered System Restore'
		});

		return { success: true };
	},

	/**
	 * Updates the backup schedule gate row. The workflow cron itself never
	 * changes, the nightly run consults this row to decide whether to execute.
	 */
	updateSchedule: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized' });
		const verdict = await verifyPermission(supabase, 'settings.company');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'Only System Admins can change the schedule.' });
		}

		const formData = await request.formData();
		const parsed = UpdateBackupScheduleSchema.safeParse({
			frequency: String(formData.get('frequency') ?? ''),
			day_of_week: String(formData.get('day_of_week') ?? ''),
			day_of_month: String(formData.get('day_of_month') ?? ''),
			enabled: String(formData.get('enabled') ?? '')
		});
		if (!parsed.success) {
			return fail(400, {
				message: parsed.error.issues[0]?.message ?? 'Invalid schedule payload.'
			});
		}

		// Server-computed audit diff, the client never supplies `changes`.
		const current = await fetchBackupSchedule(supabase);
		if (!current) return fail(500, { message: 'Backup schedule row is missing.' });

		const changes = computeScheduleChanges(current, parsed.data);
		if (Object.keys(changes).length === 0) {
			return { success: true, unchanged: true };
		}

		// RLS-enforced write via the caller's own client (settings.company WITH CHECK).
		// `.select('id')` makes zero-row writes visible: when RLS filters the update,
		// PostgREST reports no error and no rows, which would otherwise read as a
		// successful save and log a phantom audit entry.
		const { data: updatedRows, error: updateError } = await supabase
			.schema('api')
			.from('backup_schedule')
			.update({
				...parsed.data,
				updated_by: session.user.id,
				updated_at: new Date().toISOString()
			})
			.eq('id', 1)
			.select('id');

		if (updateError) {
			return fail(500, { message: `Failed to update: ${updateError.message}` });
		}

		if (updatedRows?.length !== 1) {
			return fail(500, {
				message: 'The schedule update was rejected by the database and nothing was saved.'
			});
		}

		const actorName = await resolveActorName(supabase, session.user.email);
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Updated the Backup Schedule`,
			changes,
			severityLevel: 'notice',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Updated Backup Schedule'
		});

		return { success: true };
	}
} satisfies Actions;
