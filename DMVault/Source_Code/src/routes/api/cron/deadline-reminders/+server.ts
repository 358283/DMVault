import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/private';
import { createServiceClient } from '$lib/server/supabase/admin';
import { insertNotificationBatch } from '$lib/server/services/notifications';
import { sendEmail } from '$lib/server/services/email';
import {
	addDaysISO,
	buildDeadlineEmailHtml,
	buildDeadlineEmailSubject,
	buildDeadlineEmailText,
	buildNotification,
	collectAllRecipientIds,
	daysUntilDeadline,
	DEDUP_LOOKBACK_DAYS,
	resolveAppRecipients,
	todayInManilaISO,
	WINDOW_DAYS,
	type DeadlineApplication,
	type TeamMember
} from '$lib/server/services/deadline-reminders';

/**
 * Weekly cron (GitHub Actions → POST with CRON_SECRET): the DMVault port of
 * novault's `deadline-checker` edge function. Finds non-Completed applications
 * whose statutory deadline is overdue or falls within the next 7 days
 * (Asia/Manila calendar), notifies the assigned team + System Admins in-app,
 * and emails ONE digest to all recipients via Resend (bcc — a single API call
 * regardless of team size).
 *
 * Re-runs within DEDUP_LOOKBACK_DAYS are safe: a user never gets the same
 * application's deadline notification twice inside the window.
 */
export const POST: RequestHandler = async ({ request }) => {
	const authHeader = request.headers.get('authorization');
	if (!env.CRON_SECRET || authHeader !== `Bearer ${env.CRON_SECRET}`) {
		throw error(401, 'Unauthorized');
	}

	const service = createServiceClient();
	const todayISO = todayInManilaISO();
	const windowEndISO = addDaysISO(todayISO, WINDOW_DAYS - 1);

	// 1. Overdue + this-week deadlines. The api view already excludes archived
	//    rows; 'Completed' is the only terminal status (mirrors getDeadlineUrgency).
	const { data: rows, error: fetchError } = await service
		.schema('api')
		.from('ip_applications')
		.select(
			'application_id, application_number, title_of_invention, deadline, team_assigned, status'
		)
		.not('deadline', 'is', null)
		.lte('deadline', windowEndISO)
		.neq('status', 'Completed')
		.order('deadline', { ascending: true });

	if (fetchError) {
		console.error('Deadline reminders: failed to fetch applications:', fetchError);
		throw error(500, 'Failed to fetch applications with upcoming deadlines');
	}

	const applications = (rows ?? []) as DeadlineApplication[];
	if (applications.length === 0) {
		return json({
			success: true,
			applications: 0,
			overdue: 0,
			notificationsSent: 0,
			deduped: 0,
			emailsSent: 0
		});
	}
	const appsWithDays = applications.map((app) => ({
		app,
		daysLeft: daysUntilDeadline(todayISO, app.deadline)
	}));
	const overdueCount = appsWithDays.filter(({ daysLeft }) => daysLeft < 0).length;

	// 2. Active users (view filters is_active; service role bypasses its RLS).
	const { data: userRows, error: usersError } = await service
		.schema('api')
		.from('user_profiles')
		.select('user_id, role');

	if (usersError) {
		console.error('Deadline reminders: failed to fetch users:', usersError);
		throw error(500, 'Failed to fetch users for deadline reminders');
	}
	const users = (userRows ?? []) as TeamMember[];

	// 3. Per-app recipients, minus any (user, application) pair already
	//    reminded within the dedup lookback window.
	const allRecipientIds = collectAllRecipientIds(applications, users);
	const sentKeys = new Set<string>();
	if (allRecipientIds.length > 0) {
		const lookbackISO = new Date(Date.now() - DEDUP_LOOKBACK_DAYS * 86_400_000).toISOString();
		const { data: recent } = await service
			.schema('api')
			.from('notifications')
			.select('user_id, link')
			.in('user_id', allRecipientIds)
			.in(
				'link',
				applications.map((app) => `/application/${app.application_id}`)
			)
			.gte('created_at', lookbackISO)
			.ilike('title', '%deadline%');
		for (const row of (recent ?? []) as { user_id: string; link: string }[]) {
			sentKeys.add(`${row.user_id}|${row.link}`);
		}
	}

	let notificationsSent = 0;
	let deduped = 0;
	for (const { app, daysLeft } of appsWithDays) {
		const content = buildNotification(app, daysLeft);
		const recipients = resolveAppRecipients(app, users);
		const fresh = recipients.filter((id) => !sentKeys.has(`${id}|${content.link}`));
		deduped += recipients.length - fresh.length;
		if (fresh.length === 0) continue;
		await insertNotificationBatch(service, fresh, { actorId: null, ...content });
		notificationsSent += fresh.length;
	}

	// 4. One digest email to every recipient (bcc keeps addresses private while
	//    staying a single Resend send, per the old system's usage-saving goal).
	//    Emails resolve via one listUsers call — the old edge function made one
	//    getUserById call per recipient.
	let emailsSent = 0;
	if (allRecipientIds.length > 0) {
		const { data: listData, error: listError } = await service.auth.admin.listUsers({
			page: 1,
			perPage: 1000
		});
		if (listError) {
			console.error('Deadline reminders: failed to list auth users:', listError);
			throw error(500, 'Failed to resolve recipient emails');
		}
		const emailById = new Map(listData.users.map((user) => [user.id, user.email] as const));
		const bcc = [
			...new Set(
				allRecipientIds
					.map((id) => emailById.get(id))
					.filter((email): email is string => typeof email === 'string' && email.length > 0)
			)
		];

		if (bcc.length > 0) {
			const origin = new URL(request.url).origin;
			const result = await sendEmail({
				bcc,
				subject: buildDeadlineEmailSubject(applications.length, overdueCount),
				html: buildDeadlineEmailHtml(appsWithDays, origin),
				text: buildDeadlineEmailText(appsWithDays, origin)
			});
			if (!result.success) {
				console.error('Deadline reminders: digest email failed:', result.error);
				throw error(500, 'Deadline digest email failed to send');
			}
			emailsSent = bcc.length;
		}
	}

	if (notificationsSent > 0 || emailsSent > 0) {
		await service
			.schema('api')
			.from('audit_logs')
			.insert({
				actor_id: null,
				details: `Weekly deadline reminders: ${applications.length} application(s) due (${overdueCount} overdue); ${notificationsSent} notification(s) sent (${deduped} deduped); digest email to ${emailsSent} recipient(s).`,
				severity_level: 'neutral',
				event_type: 'Sent Deadline Reminders'
			});
	}

	return json({
		success: true,
		applications: applications.length,
		overdue: overdueCount,
		notificationsSent,
		deduped,
		emailsSent
	});
};
