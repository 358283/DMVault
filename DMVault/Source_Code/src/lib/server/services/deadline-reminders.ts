import { daysBetween } from '$lib/features/timeline/helpers';
import { buildEmailButton, buildEmailLayout, escapeHtml } from './email-layout';

/**
 * Weekly deadline digest — pure logic for the /api/cron/deadline-reminders
 * endpoint. Ported from the novault `deadline-checker` edge function with
 * DMVault improvements:
 *
 *   - Links use the application UUID (`/application/<id>`); the old system
 *     linked `/application/<application_number>`, which 404s under DMVault's
 *     UUID-only routing.
 *   - Titles are HTML-escaped before interpolation into the email (the old
 *     system injected them raw).
 *   - Overdue applications are included with an "Overdue" badge (user
 *     decision), not just the upcoming week.
 *   - HTML + plaintext bodies.
 *
 * This module is deliberately free of env / Resend / Supabase imports so it
 * stays unit-testable under Vitest's node project.
 */

export interface DeadlineApplication {
	application_id: string;
	application_number: string | null;
	title_of_invention: string;
	/** YYYY-MM-DD (date column, timezone-free). */
	deadline: string;
	team_assigned: string | null;
	status: string;
}

export interface TeamMember {
	user_id: string;
	role: string;
}

export interface ApplicationWithDays {
	app: DeadlineApplication;
	/** Whole days from today until the deadline; negative when overdue. */
	daysLeft: number;
}

export type DeadlineBucket = 'overdue' | 'urgent' | 'upcoming';

/** Rolling window covered by the weekly digest: today through today + 6. */
export const WINDOW_DAYS = 7;

/** Deadlines within this many days are flagged "Urgent" (red badge). */
export const URGENT_DAYS = 3;

/** Re-runs within this many days skip already-sent deadline notifications. */
export const DEDUP_LOOKBACK_DAYS = 6;

/** Role that always receives every deadline reminder. */
export const SYSTEM_ADMIN_ROLE = 'System Admin';

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000; // Asia/Manila is UTC+8 year-round (no DST)
const DAY_MS = 86_400_000;

// ─── Date helpers ────────────────────────────────────────────────────────────

/**
 * Today's date in Asia/Manila as YYYY-MM-DD. The cron fires at 16:00 UTC
 * Sunday — midnight Monday in Manila — so the server clock (UTC on Vercel)
 * is one calendar day behind the business day. Computed from UTC getters so
 * the result is correct regardless of the host timezone.
 */
export function todayInManilaISO(now: Date = new Date()): string {
	const manila = new Date(now.getTime() + MANILA_OFFSET_MS);
	const year = manila.getUTCFullYear();
	const month = String(manila.getUTCMonth() + 1).padStart(2, '0');
	const day = String(manila.getUTCDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/** Adds whole days to a YYYY-MM-DD date (DST-safe: date math in UTC). */
export function addDaysISO(iso: string, days: number): string {
	const [year, month, day] = iso.split('-').map(Number);
	const shifted = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);
	const y = shifted.getUTCFullYear();
	const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
	const d = String(shifted.getUTCDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

/** Whole days from `todayISO` until `deadlineISO` (negative when overdue). */
export function daysUntilDeadline(todayISO: string, deadlineISO: string): number {
	return daysBetween(todayISO, deadlineISO);
}

/** Timezone-safe long date ("Monday, August 10, 2026") for date-only strings. */
export function formatDeadlineDate(iso: string): string {
	const [year, month, day] = iso.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
		weekday: 'long',
		year: 'numeric',
		month: 'long',
		day: 'numeric',
		timeZone: 'UTC'
	});
}

// ─── Bucketing ───────────────────────────────────────────────────────────────

export function bucketFor(daysLeft: number): DeadlineBucket {
	if (daysLeft < 0) return 'overdue';
	if (daysLeft <= URGENT_DAYS) return 'urgent';
	return 'upcoming';
}

/** Human relative label: "overdue by 2 days" / "due today" / "due in 5 days". */
export function relativeLabel(daysLeft: number): string {
	if (daysLeft < 0) return `overdue by ${-daysLeft} day${daysLeft === -1 ? '' : 's'}`;
	if (daysLeft === 0) return 'due today';
	return `due in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;
}

// ─── Recipients ──────────────────────────────────────────────────────────────

/**
 * Who gets notified for one application: every active user whose role matches
 * the assigned team, plus all System Admins (same fan-out as the old system).
 */
export function resolveAppRecipients(app: DeadlineApplication, users: TeamMember[]): string[] {
	const ids = new Set<string>();
	if (app.team_assigned) {
		for (const user of users) {
			if (user.role === app.team_assigned) ids.add(user.user_id);
		}
	}
	for (const user of users) {
		if (user.role === SYSTEM_ADMIN_ROLE) ids.add(user.user_id);
	}
	return [...ids];
}

/** Union of {@link resolveAppRecipients} across all applications (deduped). */
export function collectAllRecipientIds(apps: DeadlineApplication[], users: TeamMember[]): string[] {
	const all = new Set<string>();
	for (const app of apps) {
		for (const id of resolveAppRecipients(app, users)) all.add(id);
	}
	return [...all];
}

// ─── In-app notification content ─────────────────────────────────────────────

function displayAppNumber(app: DeadlineApplication): string {
	return app.application_number?.trim() || 'No App.';
}

/**
 * Notification row content for one application. The link uses the application
 * UUID — DMVault's /application/[id] routing is UUID-only (the old system's
 * application_number links 404 here).
 */
export function buildNotification(
	app: DeadlineApplication,
	daysLeft: number
): { title: string; message: string; link: string } {
	const appNum = displayAppNumber(app);
	const dateLabel = formatDeadlineDate(app.deadline);

	let title: string;
	let message: string;
	if (daysLeft < 0) {
		title = `Overdue deadline: ${appNum}`;
		message = `Application ${appNum} ("${app.title_of_invention}") missed its deadline on ${dateLabel} — ${relativeLabel(daysLeft)}.`;
	} else if (daysLeft === 0) {
		title = `Deadline today: ${appNum}`;
		message = `Application ${appNum} ("${app.title_of_invention}") has a deadline today (${dateLabel}).`;
	} else {
		title = `Deadline in ${daysLeft} day${daysLeft === 1 ? '' : 's'}: ${appNum}`;
		message = `Application ${appNum} ("${app.title_of_invention}") has a deadline on ${dateLabel}. ${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining.`;
	}

	return { title, message, link: `/application/${app.application_id}` };
}

// ─── Email content ───────────────────────────────────────────────────────────

export function buildDeadlineEmailSubject(total: number, overdueCount: number): string {
	const base = `⏰ Action Required: ${total} Deadline${total === 1 ? '' : 's'} This Week`;
	return overdueCount > 0 ? `${base} (${overdueCount} overdue)` : base;
}

const BADGE: Record<DeadlineBucket, { background: string; color: string; label: string }> = {
	overdue: { background: 'rgba(186, 44, 44, 0.1)', color: '#BA2C2C', label: 'Overdue' },
	urgent: { background: 'rgba(186, 44, 44, 0.1)', color: '#BA2C2C', label: 'Urgent' },
	upcoming: { background: 'rgba(214, 138, 46, 0.1)', color: '#D68A2E', label: 'This Week' }
};

function buildEmailRow({ app, daysLeft }: ApplicationWithDays, origin: string): string {
	const badge = BADGE[bucketFor(daysLeft)];
	const appNum = escapeHtml(displayAppNumber(app));
	const link = `${origin}/application/${app.application_id}`;
	const team = escapeHtml(app.team_assigned ?? 'Unassigned');

	return `
        <tr>
          <td style="padding: 14px 12px; border-bottom: 1px solid #EBEBEB; white-space: nowrap;">
            <a href="${link}" target="_blank" style="color: #3e4e4f; font-weight: 600;">${appNum}</a>
          </td>
          <td style="padding: 14px 12px; border-bottom: 1px solid #EBEBEB; color: #3e4e4f;">
            ${escapeHtml(app.title_of_invention)}
          </td>
          <td style="padding: 14px 12px; border-bottom: 1px solid #EBEBEB; color: rgba(65, 74, 87, 0.71); white-space: nowrap;">
            ${team}
          </td>
          <td style="padding: 14px 12px; border-bottom: 1px solid #EBEBEB; color: #3e4e4f; white-space: nowrap;">
            ${formatDeadlineDate(app.deadline)}<br />
            <span style="font-size: 12px; color: rgba(65, 74, 87, 0.71);">${relativeLabel(daysLeft)}</span>
          </td>
          <td style="padding: 14px 12px; border-bottom: 1px solid #EBEBEB; white-space: nowrap;">
            <span style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 12px; font-weight: 600; background-color: ${badge.background}; color: ${badge.color};">${badge.label}</span>
          </td>
        </tr>`;
}

/**
 * Single digest email listing every deadline, sent once to all recipients
 * (bcc) — one Resend API call per run regardless of team size. Rendered in
 * the shared DMV IP Consulting shell from email-layout.ts (same visual
 * language as the password-reset email). Input rows are rendered in the
 * order given — the endpoint sorts by deadline ascending so overdue items
 * surface first.
 */
export function buildDeadlineEmailHtml(
	applications: ApplicationWithDays[],
	origin: string
): string {
	const overdueCount = applications.filter(({ daysLeft }) => daysLeft < 0).length;
	const rows = applications.map((entry) => buildEmailRow(entry, origin)).join('');
	const count = applications.length;

	return buildEmailLayout({
		heroTitle: 'Weekly Deadline Digest',
		heroSubtitle: `The following <strong>${count} application${count === 1 ? '' : 's'}</strong> ${count === 1 ? 'has' : 'have'} a statutory deadline within the next 7 days${overdueCount > 0 ? ` — <strong style="color: #F5B8B8;">${overdueCount} ${overdueCount === 1 ? 'is' : 'are'} already overdue</strong>` : ''}.`,
		content: `<table width="100%" border="0" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; font-size: 14px; text-align: left;">
      <thead>
        <tr>
          <th style="padding: 10px 12px; border-bottom: 2px solid #EBEBEB; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: rgba(65, 74, 87, 0.71);">Application</th>
          <th style="padding: 10px 12px; border-bottom: 2px solid #EBEBEB; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: rgba(65, 74, 87, 0.71);">Title</th>
          <th style="padding: 10px 12px; border-bottom: 2px solid #EBEBEB; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: rgba(65, 74, 87, 0.71);">Team</th>
          <th style="padding: 10px 12px; border-bottom: 2px solid #EBEBEB; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: rgba(65, 74, 87, 0.71);">Deadline</th>
          <th style="padding: 10px 12px; border-bottom: 2px solid #EBEBEB; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: rgba(65, 74, 87, 0.71);">Status</th>
        </tr>
      </thead>
      <tbody>${rows}
      </tbody>
    </table>
    <div style="margin: 32px 0 0 0;">
      ${buildEmailButton({ href: `${origin}/application/timeline`, label: 'Review the Timeline' })}
    </div>`,
		footerNote:
			'You are receiving this digest because you are on the assigned team of one or more listed applications or hold the System Admin role. This is an automated weekly reminder — please do not reply.',
		siteUrl: origin
	});
}

/** Plaintext companion — improves deliverability and covers plain-text clients. */
export function buildDeadlineEmailText(
	applications: ApplicationWithDays[],
	origin: string
): string {
	const lines = applications.map(({ app, daysLeft }, index) => {
		const appNum = displayAppNumber(app);
		const team = app.team_assigned ?? 'Unassigned';
		return [
			`${index + 1}. [${appNum}] ${app.title_of_invention} — ${team}`,
			`   Deadline: ${formatDeadlineDate(app.deadline)} (${relativeLabel(daysLeft)})`,
			`   ${origin}/application/${app.application_id}`
		].join('\n');
	});

	return `Weekly deadline digest — ${applications.length} application${applications.length === 1 ? '' : 's'} due this week.

${lines.join('\n\n')}

Review the timeline: ${origin}/application/timeline

- DMV IP Consulting (automated weekly reminder, do not reply)`;
}
