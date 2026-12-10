import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
	fetchCalendarData,
	fetchTimelinePage,
	fetchTimelineTasks,
	fetchUserNames,
	parseTimelineQuery,
	TIMELINE_PAGE_SIZE
} from '$lib/server/queries/timeline';
import { fetchTeamRoles } from '$lib/server/queries/applications';
import { fetchApplicationFileSummaries } from '$lib/server/queries/files';
import { handleUpdateApplicationStatus } from '$lib/server/services/application-status';
import {
	AddTaskSchema,
	SaveTimelineRemarksSchema,
	TaskIdSchema
} from '$lib/features/timeline/types';
import {
	buildCalendarGrid,
	buildTimelineUserMap,
	gridRange,
	parseMonthParam
} from '$lib/features/timeline/helpers';
import { hasPermission } from '$lib/constants/permissions';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import { fetchUserIdsByRoles, insertNotificationBatch } from '$lib/server/services/notifications';
import { formatName } from '$lib/utils/formatter';
import { firstMarkupField } from '$lib/utils/input-injection';

export const load = (async ({ url, depends, locals: { supabase }, parent }) => {
	depends('db:timeline');

	const params = parseTimelineQuery(url.searchParams);
	const { permissions } = await parent();
	const canEdit = hasPermission(permissions ?? [], 'applications.edit');

	try {
		// One directory call powers the last-modified labels, assignee names, and
		// (for editors) the Add Task assignee picker.
		const [nameRecords, teamRoles] = await Promise.all([
			fetchUserNames(supabase),
			fetchTeamRoles(supabase)
		]);
		const users = buildTimelineUserMap(nameRecords);
		const assignees = canEdit ? nameRecords.filter((r) => r.is_active) : [];

		if (params.view === 'calendar') {
			const monthRef = parseMonthParam(params.month);
			// The grid only depends on the month (isToday is cosmetic); the query
			// range must cover the whole 6-week window, not just the calendar month.
			const range = gridRange(buildCalendarGrid(monthRef, ''));
			const calendar = await fetchCalendarData(supabase, params, range);
			return {
				filters: params,
				monthRef,
				applications: [],
				tasks: [],
				fileSummaries: [],
				pagination: { page: 1, pageCount: 1, totalCount: 0, pageSize: TIMELINE_PAGE_SIZE },
				overdueCount: 0,
				calendar,
				users,
				assignees,
				teamRoles,
				error: null
			};
		}

		const page = await fetchTimelinePage(supabase, params);
		const applicationIds = page.applications.map((a) => a.application_id);
		const [tasks, fileSummaries] = await Promise.all([
			fetchTimelineTasks(supabase, applicationIds),
			fetchApplicationFileSummaries(supabase, applicationIds)
		]);

		return {
			filters: params,
			monthRef: null,
			applications: page.applications,
			tasks,
			fileSummaries,
			pagination: {
				page: params.page,
				pageCount: page.pageCount,
				totalCount: page.totalCount,
				pageSize: TIMELINE_PAGE_SIZE
			},
			overdueCount: page.overdueCount,
			calendar: { applications: [], tasks: [] },
			users,
			assignees,
			teamRoles,
			error: null
		};
	} catch {
		return {
			filters: params,
			monthRef: null,
			applications: [],
			tasks: [],
			fileSummaries: [],
			pagination: { page: 1, pageCount: 1, totalCount: 0, pageSize: TIMELINE_PAGE_SIZE },
			overdueCount: 0,
			calendar: { applications: [], tasks: [] },
			users: {},
			assignees: [],
			teamRoles: [],
			error:
				'We encountered an error while fetching data. The server might be temporarily unavailable. Please refresh the page.'
		};
	}
}) satisfies PageServerLoad;

// ─── Shared action helpers ───────────────────────────────────────────────────

type Session = NonNullable<
	Awaited<ReturnType<Parameters<PageServerLoad>[0]['locals']['safeGetSession']>>['session']
>;

/** Session + applications.edit gate shared by all five actions. */
async function requireTimelineEditor(
	supabase: SupabaseClient,
	safeGetSession: () => Promise<{ session: Session | null }>
): Promise<{ session: Session } | { failure: ReturnType<typeof fail> }> {
	const { session } = await safeGetSession();
	if (!session) return { failure: fail(401, { formError: 'Unauthorized.' }) };

	const verdict = await verifyPermission(supabase, 'applications.edit');
	if (verdict === 'unavailable') {
		return { failure: fail(503, { formError: PERMISSIONS_UNAVAILABLE_MESSAGE }) };
	}
	if (verdict === 'denied') {
		return { failure: fail(403, { formError: 'You do not have permission to edit cases.' }) };
	}
	return { session };
}

/** Audit-style actor name ("F. M. Last", email fallback). */
async function resolveActorName(supabase: SupabaseClient, fallback: string): Promise<string> {
	const { data: profile } = await supabase.schema('api').rpc('get_my_profile');
	const row = Array.isArray(profile) ? profile[0] : profile;
	return row
		? formatName(row.first_name ?? '', row.middle_name ?? null, row.last_name ?? '')
		: fallback;
}

function resolveIp(getClientAddress: () => string): string {
	const ip = getClientAddress();
	return ip === '::1' ? '127.0.0.1' : ip;
}

/**
 * Blocks and audits HTML/script markup in free-text fields, mirroring the
 * invoices/new guard. Returns a `fail` result when markup is found (after
 * writing an `Input Injection Attempt` audit entry) or null when clean.
 */
async function rejectInjectedMarkup(
	supabase: SupabaseClient,
	session: Session,
	actorName: string,
	ipAddress: string,
	fields: Array<[string, string]>
): Promise<ReturnType<typeof fail> | null> {
	const markup = firstMarkupField(fields);
	if (!markup) return null;

	await insertAuditLog(supabase, {
		actorId: session.user.id,
		details: `${actorName} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
		severityLevel: 'warning',
		ipAddress,
		eventType: 'Input Injection Attempt'
	});

	return fail(400, { formError: `"${markup.field}" contains disallowed HTML/script content.` });
}

/** Fetches the RLS-visible application row an action operates on (404 when invisible). */
async function fetchActionTarget(supabase: SupabaseClient, applicationId: string) {
	const { data } = await supabase
		.schema('api')
		.from('ip_applications')
		.select(
			'application_id, title_of_invention, application_number, team_assigned, status, remarks'
		)
		.eq('application_id', applicationId)
		.maybeSingle();
	return data;
}

/** Fetches an RLS-visible task row (null when missing or not permitted). */
async function fetchActionTask(supabase: SupabaseClient, taskId: string) {
	const { data } = await supabase
		.schema('api')
		.from('application_tasks')
		.select('task_id, application_id, title, is_completed')
		.eq('task_id', taskId)
		.maybeSingle();
	return data;
}

export const actions = {
	/** Status pipeline advance from a card (enforces IPOPHL required documents on forward moves). */
	updateStatus: (event) => handleUpdateApplicationStatus(event),

	/** Inline remarks edit (old page trusted the client-side audit diff). */
	saveRemarks: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const gate = await requireTimelineEditor(supabase, safeGetSession);
		if ('failure' in gate) return gate.failure;
		const { session } = gate;

		const parsed = SaveTimelineRemarksSchema.safeParse(
			Object.fromEntries(await request.formData())
		);
		if (!parsed.success) return fail(400, { formError: 'Invalid remarks payload.' });

		const actorName = await resolveActorName(supabase, session.user.email ?? 'Unknown');
		const ipAddress = resolveIp(getClientAddress);

		// Reject HTML/script markup before any write (defense-in-depth on top of
		// Svelte auto-escaping); mirrors the invoices/new guard.
		const injected = await rejectInjectedMarkup(supabase, session, actorName, ipAddress, [
			['remarks', parsed.data.remarks]
		]);
		if (injected) return injected;

		const target = await fetchActionTarget(supabase, parsed.data.application_id);
		if (!target) return fail(404, { formError: 'Application not found or not accessible.' });

		const nextRemarks = parsed.data.remarks === '' ? null : parsed.data.remarks;
		if ((target.remarks ?? null) === nextRemarks) {
			return { success: true, message: 'Remarks unchanged.' };
		}

		const { error } = await supabase
			.schema('api')
			.from('ip_applications')
			.update({ remarks: nextRemarks })
			.eq('application_id', parsed.data.application_id);
		if (error) {
			console.error('Timeline remarks update failed:', error);
			return fail(500, { formError: 'Failed to save remarks.' });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} edited remarks of "${target.title_of_invention}"`,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Edited Remarks',
			changes: { remarks: { old: target.remarks ?? '', new: nextRemarks ?? '' } }
		});

		return { success: true, message: 'Remarks updated.' };
	},

	/** New case task with assignee + due date (issue 3). */
	addTask: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const gate = await requireTimelineEditor(supabase, safeGetSession);
		if ('failure' in gate) return gate.failure;
		const { session } = gate;

		const raw = Object.fromEntries(await request.formData());
		const parsed = AddTaskSchema.safeParse({
			application_id: raw.application_id,
			title: raw.title,
			description:
				typeof raw.description === 'string' && raw.description.trim() !== ''
					? raw.description
					: null,
			assigned_to:
				typeof raw.assigned_to === 'string' && raw.assigned_to !== '' ? raw.assigned_to : null,
			due_date: typeof raw.due_date === 'string' && raw.due_date !== '' ? raw.due_date : null
		});
		if (!parsed.success) {
			return fail(400, { formError: parsed.error.issues[0]?.message ?? 'Invalid task payload.' });
		}

		const actorName = await resolveActorName(supabase, session.user.email ?? 'Unknown');
		const ipAddress = resolveIp(getClientAddress);

		// Reject HTML/script markup before any write (defense-in-depth on top of
		// Svelte auto-escaping); mirrors the invoices/new guard.
		const injected = await rejectInjectedMarkup(supabase, session, actorName, ipAddress, [
			['title', parsed.data.title],
			['description', parsed.data.description ?? '']
		]);
		if (injected) return injected;

		const target = await fetchActionTarget(supabase, parsed.data.application_id);
		if (!target) return fail(404, { formError: 'Application not found or not accessible.' });

		const { error } = await supabase.schema('api').from('application_tasks').insert({
			application_id: parsed.data.application_id,
			title: parsed.data.title,
			description: parsed.data.description,
			assigned_to: parsed.data.assigned_to,
			due_date: parsed.data.due_date,
			created_by: session.user.id
		});
		if (error) {
			console.error('Timeline add task failed:', error);
			return fail(500, { formError: 'Failed to add the task.' });
		}

		const dueSuffix = parsed.data.due_date ? ` (due ${parsed.data.due_date})` : '';

		// Assignee gets a personal notification; the rest of the team gets the fan-out.
		if (parsed.data.assigned_to && parsed.data.assigned_to !== session.user.id) {
			await insertNotificationBatch(supabase, [parsed.data.assigned_to], {
				actorId: session.user.id,
				title: 'Task assigned to you',
				message: `${actorName} assigned you the task "${parsed.data.title}" for "${target.title_of_invention}"${dueSuffix}.`,
				link: '/application/timeline'
			});
		}
		if (target.team_assigned) {
			const teamIds = (
				await fetchUserIdsByRoles(supabase, [target.team_assigned], session.user.id)
			).filter((id) => id !== parsed.data.assigned_to);
			await insertNotificationBatch(supabase, teamIds, {
				actorId: session.user.id,
				title: 'New Task Added',
				message: `${actorName} added the task "${parsed.data.title}" to "${target.title_of_invention}"${dueSuffix}.`,
				link: '/application/timeline'
			});
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} added task "${parsed.data.title}" to "${target.title_of_invention}"${dueSuffix}`,
			ipAddress,
			eventType: 'Added Task'
		});

		return { success: true, message: 'Task added.' };
	},

	/** One-way completion (old UI had no un-complete). */
	toggleTask: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const gate = await requireTimelineEditor(supabase, safeGetSession);
		if ('failure' in gate) return gate.failure;
		const { session } = gate;

		const parsed = TaskIdSchema.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { formError: 'Invalid task reference.' });

		const task = await fetchActionTask(supabase, parsed.data.task_id);
		if (!task) return fail(404, { formError: 'Task not found or not accessible.' });
		if (task.is_completed) return fail(400, { formError: 'Task is already completed.' });

		const target = await fetchActionTarget(supabase, task.application_id);

		const { error } = await supabase
			.schema('api')
			.from('application_tasks')
			.update({
				is_completed: true,
				completed_by: session.user.id,
				completed_at: new Date().toISOString()
			})
			.eq('task_id', task.task_id);
		if (error) {
			console.error('Timeline complete task failed:', error);
			return fail(500, { formError: 'Failed to complete the task.' });
		}

		const actorName = await resolveActorName(supabase, session.user.email ?? 'Unknown');
		const appTitle = target?.title_of_invention ?? 'an application';

		if (target?.team_assigned) {
			const teamIds = await fetchUserIdsByRoles(supabase, [target.team_assigned], session.user.id);
			await insertNotificationBatch(supabase, teamIds, {
				actorId: session.user.id,
				title: 'Task Completed',
				message: `${actorName} completed the task "${task.title}" for "${appTitle}".`,
				link: '/application/timeline'
			});
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} completed task "${task.title}" in "${appTitle}"`,
			ipAddress: resolveIp(getClientAddress),
			eventType: 'Completed Task'
		});

		return { success: true, message: 'Task marked as complete.' };
	},

	/** Delete a task (RLS already permits editors; the old UI had no affordance). */
	deleteTask: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const gate = await requireTimelineEditor(supabase, safeGetSession);
		if ('failure' in gate) return gate.failure;
		const { session } = gate;

		const parsed = TaskIdSchema.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { formError: 'Invalid task reference.' });

		const task = await fetchActionTask(supabase, parsed.data.task_id);
		if (!task) return fail(404, { formError: 'Task not found or not accessible.' });
		const target = await fetchActionTarget(supabase, task.application_id);

		const { error } = await supabase
			.schema('api')
			.from('application_tasks')
			.delete()
			.eq('task_id', task.task_id);
		if (error) {
			console.error('Timeline delete task failed:', error);
			return fail(500, { formError: 'Failed to delete the task.' });
		}

		const actorName = await resolveActorName(supabase, session.user.email ?? 'Unknown');
		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} deleted task "${task.title}" from "${target?.title_of_invention ?? 'an application'}"`,
			severityLevel: 'warning',
			ipAddress: resolveIp(getClientAddress),
			eventType: 'Deleted Task'
		});

		return { success: true, message: 'Task deleted.' };
	}
} satisfies Actions;
