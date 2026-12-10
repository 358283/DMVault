import { describe, expect, it } from 'vitest';
import {
	addDaysISO,
	bucketFor,
	buildDeadlineEmailHtml,
	buildDeadlineEmailSubject,
	buildDeadlineEmailText,
	buildNotification,
	collectAllRecipientIds,
	daysUntilDeadline,
	formatDeadlineDate,
	relativeLabel,
	resolveAppRecipients,
	todayInManilaISO,
	URGENT_DAYS,
	WINDOW_DAYS,
	type DeadlineApplication,
	type TeamMember
} from './deadline-reminders';
import { EMAIL_LOGO_URL } from './email-layout';

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PATENT_USER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TM_USER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const USERS: TeamMember[] = [
	{ user_id: ADMIN, role: 'System Admin' },
	{ user_id: PATENT_USER, role: 'Patent Team' },
	{ user_id: TM_USER, role: 'TM Team' }
];

function makeApp(overrides: Partial<DeadlineApplication> = {}): DeadlineApplication {
	return {
		application_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
		application_number: 'P-2026-001',
		title_of_invention: 'Solar Pump',
		deadline: '2026-08-12',
		team_assigned: 'Patent Team',
		status: 'Examination',
		...overrides
	};
}

describe('todayInManilaISO', () => {
	it('rolls to Monday at 16:00 UTC Sunday (midnight Manila, when the cron fires)', () => {
		expect(todayInManilaISO(new Date('2026-08-09T16:00:00Z'))).toBe('2026-08-10');
	});

	it('matches the UTC date once Manila and UTC are on the same day', () => {
		expect(todayInManilaISO(new Date('2026-08-10T09:00:00Z'))).toBe('2026-08-10');
	});

	it('does not roll early in the UTC morning', () => {
		expect(todayInManilaISO(new Date('2026-08-10T15:59:59Z'))).toBe('2026-08-10');
	});
});

describe('addDaysISO', () => {
	it('defines the rolling window end (today + WINDOW_DAYS - 1)', () => {
		expect(addDaysISO('2026-08-10', WINDOW_DAYS - 1)).toBe('2026-08-16');
	});

	it('crosses month and year boundaries', () => {
		expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
	});
});

describe('daysUntilDeadline', () => {
	it('is negative for overdue, zero for today, positive ahead', () => {
		expect(daysUntilDeadline('2026-08-10', '2026-08-08')).toBe(-2);
		expect(daysUntilDeadline('2026-08-10', '2026-08-10')).toBe(0);
		expect(daysUntilDeadline('2026-08-10', '2026-08-13')).toBe(3);
	});
});

describe('bucketFor', () => {
	it('buckets overdue / urgent (<= URGENT_DAYS) / upcoming', () => {
		expect(bucketFor(-1)).toBe('overdue');
		expect(bucketFor(0)).toBe('urgent');
		expect(bucketFor(URGENT_DAYS)).toBe('urgent');
		expect(bucketFor(URGENT_DAYS + 1)).toBe('upcoming');
		expect(bucketFor(WINDOW_DAYS - 1)).toBe('upcoming');
	});
});

describe('relativeLabel', () => {
	it('pluralizes overdue, today, and future labels', () => {
		expect(relativeLabel(-1)).toBe('overdue by 1 day');
		expect(relativeLabel(-3)).toBe('overdue by 3 days');
		expect(relativeLabel(0)).toBe('due today');
		expect(relativeLabel(1)).toBe('due in 1 day');
		expect(relativeLabel(5)).toBe('due in 5 days');
	});
});

describe('formatDeadlineDate', () => {
	it('renders a timezone-safe long date', () => {
		expect(formatDeadlineDate('2026-08-10')).toBe('Monday, August 10, 2026');
	});
});

describe('resolveAppRecipients', () => {
	it('fans out to the assigned team plus all System Admins', () => {
		expect(resolveAppRecipients(makeApp(), USERS).sort()).toEqual([ADMIN, PATENT_USER].sort());
	});

	it('notifies only System Admins when no team is assigned', () => {
		expect(resolveAppRecipients(makeApp({ team_assigned: null }), USERS)).toEqual([ADMIN]);
	});

	it('notifies only System Admins when the team has no members', () => {
		expect(resolveAppRecipients(makeApp({ team_assigned: 'Copyright Team' }), USERS)).toEqual([
			ADMIN
		]);
	});
});

describe('collectAllRecipientIds', () => {
	it('unions recipients across applications without duplicates', () => {
		const apps = [makeApp(), makeApp({ team_assigned: 'TM Team' })];
		expect(collectAllRecipientIds(apps, USERS).sort()).toEqual(
			[ADMIN, PATENT_USER, TM_USER].sort()
		);
	});
});

describe('buildNotification', () => {
	it('links by application UUID (DMVault routing is UUID-only)', () => {
		const note = buildNotification(makeApp(), 2);
		expect(note.link).toBe('/application/dddddddd-dddd-4ddd-8ddd-dddddddddddd');
		expect(note.link).not.toContain('P-2026-001');
	});

	it('builds overdue / today / upcoming titles', () => {
		expect(buildNotification(makeApp(), -2).title).toBe('Overdue deadline: P-2026-001');
		expect(buildNotification(makeApp(), 0).title).toBe('Deadline today: P-2026-001');
		expect(buildNotification(makeApp(), 1).title).toBe('Deadline in 1 day: P-2026-001');
		expect(buildNotification(makeApp(), 4).title).toBe('Deadline in 4 days: P-2026-001');
	});

	it('references human-readable identifiers in the message, never the UUID', () => {
		const note = buildNotification(makeApp(), 2);
		expect(note.message).toContain('P-2026-001');
		expect(note.message).toContain('Solar Pump');
		expect(note.message).toContain('Wednesday, August 12, 2026');
		expect(note.message).not.toContain(makeApp().application_id);
	});

	it('falls back to "No App." when the application number is missing', () => {
		expect(buildNotification(makeApp({ application_number: '  ' }), 3).title).toBe(
			'Deadline in 3 days: No App.'
		);
	});
});

describe('buildDeadlineEmailSubject', () => {
	it('pluralizes and appends the overdue count only when present', () => {
		expect(buildDeadlineEmailSubject(1, 0)).toBe('⏰ Action Required: 1 Deadline This Week');
		expect(buildDeadlineEmailSubject(3, 0)).toBe('⏰ Action Required: 3 Deadlines This Week');
		expect(buildDeadlineEmailSubject(3, 1)).toBe(
			'⏰ Action Required: 3 Deadlines This Week (1 overdue)'
		);
	});
});

describe('buildDeadlineEmailHtml', () => {
	const origin = 'https://dmv.example.com';

	it('links rows to UUID application routes and escapes interpolated values', () => {
		const html = buildDeadlineEmailHtml(
			[{ app: makeApp({ title_of_invention: '<script>alert(1)</script>' }), daysLeft: 2 }],
			origin
		);
		expect(html).toContain(`${origin}/application/dddddddd-dddd-4ddd-8ddd-dddddddddddd`);
		expect(html).not.toContain('<script>');
		expect(html).toContain('&lt;script&gt;');
	});

	it('renders overdue rows with the Overdue badge and notes the count in the intro', () => {
		const html = buildDeadlineEmailHtml(
			[
				{ app: makeApp({ application_number: 'P-OLD' }), daysLeft: -2 },
				{ app: makeApp({ application_number: 'P-NEW' }), daysLeft: 5 }
			],
			origin
		);
		expect(html).toContain('Overdue');
		expect(html).toContain('1 is already overdue');
		expect(html).toContain('overdue by 2 days');
	});

	it('falls back to "Unassigned" and "No App." for missing values', () => {
		const html = buildDeadlineEmailHtml(
			[{ app: makeApp({ team_assigned: null, application_number: null }), daysLeft: 4 }],
			origin
		);
		expect(html).toContain('Unassigned');
		expect(html).toContain('No App.');
	});

	it('wraps the digest in the DMV-branded shell with a timeline call-to-action', () => {
		const html = buildDeadlineEmailHtml([{ app: makeApp(), daysLeft: 2 }], origin);
		expect(html).toContain(EMAIL_LOGO_URL);
		expect(html).toContain('DMV IP CONSULTING');
		expect(html).toContain('background-color: #3e4e4f');
		expect(html).toContain(`${origin}/application/timeline`);
		expect(html).toContain('Review the Timeline');
	});
});

describe('buildDeadlineEmailText', () => {
	it('lists every application with a UUID link and the timeline URL', () => {
		const text = buildDeadlineEmailText(
			[{ app: makeApp(), daysLeft: 2 }],
			'https://dmv.example.com'
		);
		expect(text).toContain('[P-2026-001] Solar Pump — Patent Team');
		expect(text).toContain(
			'https://dmv.example.com/application/dddddddd-dddd-4ddd-8ddd-dddddddddddd'
		);
		expect(text).toContain('https://dmv.example.com/application/timeline');
	});
});
