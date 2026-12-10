import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/private';
import { createServiceClient } from '$lib/server/supabase/admin';
import { countExpiringItems, purgeExpiredArchivedItems } from '$lib/server/services/archive-purge';
import { insertNotificationBatch } from '$lib/server/services/notifications';
import { EXPIRING_SOON_DAYS, RETENTION_DAYS } from '$lib/features/archive/types';

/**
 * Daily cron: permanently deletes items archived > 30 days ago and warns
 * System Admins about items entering the final 7-day window.
 * Secured via CRON_SECRET Bearer header (Vercel cron).
 *
 * Deletion order respects RESTRICT FKs: files → applications → clients.
 * Parents that still reference remaining children are skipped and become
 * eligible on a later run.
 */
export const POST: RequestHandler = async ({ request }) => {
	const authHeader = request.headers.get('authorization');
	if (!env.CRON_SECRET || authHeader !== `Bearer ${env.CRON_SECRET}`) {
		throw error(401, 'Unauthorized');
	}

	const service = createServiceClient();
	const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

	// ── 1. Expiring-soon digest (before the purge runs) ───────────────────────
	const expiring = await countExpiringItems(service, EXPIRING_SOON_DAYS);
	const expiringTotal = expiring.clients + expiring.applications + expiring.files;
	let notifiedExpiring = false;

	if (expiringTotal > 0) {
		const title = `Archive: ${expiringTotal} item${expiringTotal === 1 ? '' : 's'} expire within ${EXPIRING_SOON_DAYS} days`;
		// Dedup: skip when the same digest already went out today.
		const startOfToday = new Date();
		startOfToday.setUTCHours(0, 0, 0, 0);
		const { count: alreadySent } = await service
			.schema('api')
			.from('notifications')
			.select('id', { count: 'exact', head: true })
			.eq('title', title)
			.gte('created_at', startOfToday.toISOString());

		if ((alreadySent ?? 0) === 0) {
			const adminIds = await fetchSystemAdminIds(service);
			const parts = (
				[
					[expiring.clients, 'client'],
					[expiring.applications, 'application'],
					[expiring.files, 'file']
				] as const
			)
				.filter(([n]) => n > 0)
				.map(([n, label]) => `${n} ${label}${n === 1 ? '' : 's'}`)
				.join(', ');
			await insertNotificationBatch(service, adminIds, {
				actorId: null,
				title,
				message: `${parts} will be permanently wiped when their 30-day retention window ends. Review them in the Archive.`,
				link: '/archive?type=expiring'
			});
			notifiedExpiring = adminIds.length > 0;
		}
	}

	// ── 2. Purge expired items ────────────────────────────────────────────────
	const summary = await purgeExpiredArchivedItems(service, cutoff);
	const purgedTotal = summary.clients + summary.applications + summary.files;

	if (purgedTotal > 0) {
		// System audit entry (actor_id null — no user session in cron context).
		await service
			.schema('api')
			.from('audit_logs')
			.insert({
				actor_id: null,
				details: `Automated purge: permanently deleted ${summary.files} file(s), ${summary.applications} application(s), ${summary.clients} client(s) archived more than ${RETENTION_DAYS} days ago.`,
				severity_level: 'warning',
				event_type: 'Purged Archived Items'
			});

		const adminIds = await fetchSystemAdminIds(service);
		await insertNotificationBatch(service, adminIds, {
			actorId: null,
			title: `Archive purge: ${purgedTotal} item${purgedTotal === 1 ? '' : 's'} permanently deleted`,
			message: `The daily retention purge removed ${summary.files} file(s), ${summary.applications} application(s), and ${summary.clients} client(s) that exceeded the ${RETENTION_DAYS}-day window.`,
			link: '/archive'
		});
	}

	if (summary.storageErrors.length > 0) {
		console.error('Purge storage errors:', summary.storageErrors);
	}

	return json({ success: true, purged: summary, expiring, notifiedExpiring });
};

/** Active System Admin user ids (service client — RLS bypassed). */
async function fetchSystemAdminIds(
	service: ReturnType<typeof createServiceClient>
): Promise<string[]> {
	const { data, error } = await service
		.schema('api')
		.from('user_profiles')
		.select('user_id')
		.eq('role', 'System Admin')
		.eq('is_active', true);
	if (error) {
		console.error('Failed to fetch System Admins:', error);
		return [];
	}
	return (data ?? []).map((row: { user_id: string }) => row.user_id);
}
