import { describe, expect, it } from 'vitest';
import type { AuditLog } from './types';
import {
	AUDIT_TRAIL_CSV_COLUMNS,
	auditTrailFilename,
	buildAuditTrailCsv,
	describeAuditFilters,
	describeDateRange,
	formatActor,
	formatActorName,
	formatActorRole,
	formatChanges
} from './export';

const baseLog: AuditLog = {
	log_id: '123e4567-e89b-12d3-a456-426614174000',
	actor_id: '987e6543-e21b-12d3-a456-426614174000',
	details: 'Alice Smith changed role of Bob Jones',
	severity_level: 'notice',
	ip_address: '8.8.8.8',
	ip_location: 'Mountain View, United States',
	event_type: 'Edited Account',
	changes: { Role: { old: 'Auditor', new: 'System Admin' } },
	timestamp: '2026-09-17T06:05:03.000Z',
	user_profiles: { first_name: 'Alice', last_name: 'Smith', role: 'System Admin' }
};

const meta = {
	generatedAt: '9/17/2026, 2:05:03 PM',
	filterSummary: 'severity notice',
	rowCount: 1,
	totalCount: 1,
	truncated: false
};

describe('formatActor / formatActorRole', () => {
	it('joins the profile name and falls back to Unknown', () => {
		expect(formatActor(baseLog.user_profiles)).toBe('Alice Smith');
		expect(formatActor(null)).toBe('Unknown');
		expect(formatActor(undefined)).toBe('Unknown');
		expect(formatActor({ first_name: '  ', last_name: null, role: null })).toBe('Unknown');
	});

	it('reads the role, defaulting to an empty string', () => {
		expect(formatActorRole(baseLog.user_profiles)).toBe('System Admin');
		expect(formatActorRole(null)).toBe('');
	});
});

describe('formatActorName', () => {
	const actorNames = { [baseLog.actor_id as string]: 'Alice B. Smith' };

	it('prefers the trail vocabulary over the profile embed', () => {
		expect(formatActorName(baseLog, actorNames)).toBe('Alice B. Smith');
	});

	it('falls back to the profile embed when the actor is unknown', () => {
		expect(formatActorName(baseLog, {})).toBe('Alice Smith');
		expect(formatActorName(baseLog)).toBe('Alice Smith');
	});

	it('falls back to the embed when the log carries no actor id', () => {
		expect(formatActorName({ ...baseLog, actor_id: null }, actorNames)).toBe('Alice Smith');
		expect(formatActorName({ ...baseLog, actor_id: null, user_profiles: null })).toBe('Unknown');
	});
});

describe('formatChanges', () => {
	it('returns an empty cell when there is no diff', () => {
		expect(formatChanges(null)).toBe('');
		expect(formatChanges(undefined)).toBe('');
	});

	it('quotes strings, prints scalars raw, and joins entries with " ; "', () => {
		const changes = {
			Role: { old: 'Auditor', new: 'System Admin' },
			Active: { old: true, new: false },
			Seats: { old: 3, new: 5 }
		};
		expect(formatChanges(changes)).toBe(
			'Role: "Auditor" → "System Admin" ; Active: true → false ; Seats: 3 → 5'
		);
	});

	it('JSON-encodes non-scalar values and renders null as empty', () => {
		expect(formatChanges({ Scope: { old: null, new: ['a', 'b'] } })).toBe('Scope:  → ["a","b"]');
	});
});

describe('describeAuditFilters', () => {
	const none = {
		search: '',
		severities: [] as string[],
		eventTypes: [] as string[],
		actors: [] as string[],
		from: '',
		to: ''
	};

	it('is empty for the unfiltered view', () => {
		expect(describeAuditFilters(none)).toBe('');
	});

	it('describes every active filter dimension', () => {
		expect(
			describeAuditFilters({
				search: 'login',
				severities: ['warning', 'danger'],
				eventTypes: ['Logged In'],
				actors: ['system'],
				from: '2026-09-01T00:00:00.000Z',
				to: '2026-09-18T00:00:00.000Z'
			})
		).toBe(
			'search "login", severity warning or danger, event "Logged In", actor system, ' +
				'from 2026-09-01 to 2026-09-18'
		);
	});
});

describe('describeDateRange', () => {
	it('renders both bounds, one bound, or nothing', () => {
		expect(describeDateRange('', '')).toBe('');
		expect(describeDateRange('2026-09-01T00:00:00.000Z', '')).toBe('from 2026-09-01');
		expect(describeDateRange('', '2026-09-18T00:00:00.000Z')).toBe('until 2026-09-18');
		expect(describeDateRange('2026-09-01T00:00:00.000Z', '2026-09-18T00:00:00.000Z')).toBe(
			'from 2026-09-01 to 2026-09-18'
		);
	});
});

describe('auditTrailFilename', () => {
	it('stamps the local date and time', () => {
		expect(auditTrailFilename(new Date(2026, 8, 17, 14, 5, 3))).toBe(
			'dmvault-audit-trail-2026-09-17-140503.csv'
		);
	});
});

describe('buildAuditTrailCsv', () => {
	it('writes a preamble, header, and one row per event', () => {
		const csv = buildAuditTrailCsv([baseLog], meta);
		const lines = csv.split('\r\n');

		expect(lines[0]).toBe('Audit Trail Export');
		// Cells containing a comma are RFC 4180-quoted.
		expect(lines[1]).toBe('Generated,"9/17/2026, 2:05:03 PM"');
		expect(lines[2]).toBe('Filters,severity notice');
		expect(lines[3]).toBe('Rows,1 of 1');
		expect(lines[4]).toBe('');
		expect(lines[5]).toBe([...AUDIT_TRAIL_CSV_COLUMNS].join(','));
		expect(csv).toContain('"Role: ""Auditor"" → ""System Admin"""');
		expect(csv).toContain('8.8.8.8,"Mountain View, United States"');
		expect(csv).not.toContain('Export truncated');
	});

	it('RFC 4180-quotes values containing commas, quotes, or newlines', () => {
		const csv = buildAuditTrailCsv([{ ...baseLog, details: 'He said "hello", then left' }], meta);
		expect(csv).toContain('"He said ""hello"", then left"');
	});

	it('appends a truncation note when the cap was hit', () => {
		const csv = buildAuditTrailCsv([baseLog], {
			...meta,
			rowCount: 1,
			totalCount: 5,
			truncated: true
		});
		expect(csv).toContain('Rows,1 of 5');
		expect(csv).toContain(
			'Export truncated at 1 of 5 matching events. Narrow the filters to capture the remainder.'
		);
	});
});
