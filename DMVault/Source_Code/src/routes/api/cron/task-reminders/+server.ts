import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/private';
import { createServiceClient } from '$lib/server/supabase/admin';
import { insertNotificationBatch } from '$lib/server/services/notifications';
import { toLocalISODate } from '$lib/features/timeline/helpers';

interface DueTaskRow {
	task_id: string;
	title: string;
	due_date: string;
	assigned_to: string;
	application_id: string;
}

type ReminderBucket = 'overdue' | 'today' | 'tomorrow';

const BUCKET_TITLES: Record<ReminderBucket, (taskTitle: string) => string> = {
	overdue: (t) => `Task overdue: "${t}"`,
	today: (t) => `Task due today: "${t}"`,
	tomorrow: (t) => `Task due tomorrow: "${t}"`
};

/**
 * Daily cron (GitHub Actions → POST with CRON_SECRET): notifies assignees of
 * open tasks that are overdue, due today, or due tomorrow. Deduped per day —
 * the same reminder never goes out twice for the same task on the same day.
 *
 * Scope: assigned tasks only — the assignee is the accountable owner; an
 * unassigned dated task surfaces on the calendar but spams no one.
 */
export const POST: RequestHandler = async ({ request }) => {
	const authHeader = request.headers.get('authorization');
	if (!env.CRON_SECRET || authHeader !== `Bearer ${env.CRON_SECRET}`) {
		throw error(401, 'Unauthorized');
	}

	const service = createServiceClient();
	const now = Date.now();
	const todayISO = toLocalISODate(new Date(now));
	const tomorrowISO = toLocalISODate(new Date(now + 86_400_000));

	// 1. Open, assigned tasks due on or before tomorrow.
	const { data: dueRows, error: dueError } = await service
		.schema('api')
		.from('application_tasks')
		.select('task_id, title, due_date, assigned_to, application_id')
		.eq('is_completed', false)
		.not('assigned_to', 'is', null)
		.not('due_date', 'is', null)
		.lte('due_date', tomorrowISO);

	if (dueError) {
		console.error('Task reminders: failed to fetch due tasks:', dueError);
		throw error(500, 'Failed to fetch due tasks');
	}

	const tasks = (dueRows ?? []) as DueTaskRow[];
	if (tasks.length === 0) {
		return json({ success: true, sent: 0, overdue: 0, today: 0, tomorrow: 0, deduped: 0 });
	}

	// 2. Parent application titles for the message body (second query keeps the
	//    first one lean and avoids cross-view embed surprises).
	const appIds = [...new Set(tasks.map((t) => t.application_id))];
	const { data: appRows } = await service
		.schema('api')
		.from('ip_applications')
		.select('application_id, title_of_invention')
		.in('application_id', appIds);
	const appTitles = new Map<string, string>(
		(appRows ?? []).map((a: { application_id: string; title_of_invention: string }) => [
			a.application_id,
			a.title_of_invention
		])
	);

	// 3. Bucket + build the candidate notifications.
	const candidates: { task: DueTaskRow; bucket: ReminderBucket; title: string; message: string }[] =
		[];
	for (const task of tasks) {
		const bucket: ReminderBucket =
			task.due_date < todayISO ? 'overdue' : task.due_date === todayISO ? 'today' : 'tomorrow';
		const appTitle = appTitles.get(task.application_id) ?? 'an application';
		const when =
			bucket === 'overdue'
				? `was due on ${task.due_date} and is now overdue`
				: bucket === 'today'
					? 'is due today'
					: `is due tomorrow (${task.due_date})`;
		candidates.push({
			task,
			bucket,
			title: BUCKET_TITLES[bucket](task.title),
			message: `Your task "${task.title}" for "${appTitle}" ${when}.`
		});
	}

	// 4. Dedup: skip reminders that already went out today (UTC window).
	const startOfToday = new Date(now);
	startOfToday.setUTCHours(0, 0, 0, 0);
	const assigneeIds = [...new Set(tasks.map((t) => t.assigned_to))];
	const { data: alreadySent } = await service
		.schema('api')
		.from('notifications')
		.select('user_id, title')
		.in('user_id', assigneeIds)
		.in(
			'title',
			candidates.map((c) => c.title)
		)
		.gte('created_at', startOfToday.toISOString());
	const sentKeys = new Set(
		(alreadySent ?? []).map((n: { user_id: string; title: string }) => `${n.user_id}|${n.title}`)
	);

	// 5. Deliver.
	let sent = 0;
	const counts: Record<ReminderBucket, number> = { overdue: 0, today: 0, tomorrow: 0 };
	for (const candidate of candidates) {
		const key = `${candidate.task.assigned_to}|${candidate.title}`;
		if (sentKeys.has(key)) continue;
		await insertNotificationBatch(service, [candidate.task.assigned_to], {
			actorId: null,
			title: candidate.title,
			message: candidate.message,
			link: '/application/timeline'
		});
		sent++;
		counts[candidate.bucket]++;
	}

	if (sent > 0) {
		await service
			.schema('api')
			.from('audit_logs')
			.insert({
				actor_id: null,
				details: `Automated task reminders: ${sent} sent (${counts.overdue} overdue, ${counts.today} due today, ${counts.tomorrow} due tomorrow).`,
				severity_level: 'neutral',
				event_type: 'Sent Task Reminders'
			});
	}

	return json({
		success: true,
		sent,
		overdue: counts.overdue,
		today: counts.today,
		tomorrow: counts.tomorrow,
		deduped: candidates.length - sent
	});
};
