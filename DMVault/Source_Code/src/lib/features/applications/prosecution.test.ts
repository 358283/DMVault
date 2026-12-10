import { describe, expect, it } from 'vitest';
import {
	buildProsecutionMilestones,
	buildProsecutionTrack,
	getUpcomingTasks,
	type ProsecutionApplicationInput
} from './prosecution';
import type { ApplicationTask } from '$lib/features/timeline/types';

const TODAY = '2026-08-08';

function makeApp(
	overrides: Partial<ProsecutionApplicationInput> = {}
): ProsecutionApplicationInput {
	return {
		created_at: '2026-01-05T08:00:00Z',
		filling_date: null,
		mailing_date: null,
		publication_date: null,
		deadline: null,
		status: 'Drafting',
		type_of_office_action: null,
		type_of_invention: { id: 1, name: 'Patent' },
		pre_protection_status: null,
		...overrides
	};
}

function makeTask(overrides: Partial<ApplicationTask> = {}): ApplicationTask {
	return {
		task_id: crypto.randomUUID(),
		application_id: crypto.randomUUID(),
		title: 'Task',
		description: null,
		is_completed: false,
		completed_by: null,
		completed_at: null,
		created_by: crypto.randomUUID(),
		created_at: '2026-08-01T00:00:00Z',
		assigned_to: null,
		due_date: null,
		...overrides
	};
}

describe('buildProsecutionTrack', () => {
	it('produces distinct milestone IDs, labels, and subtitles for all 5 invention types', () => {
		const patent = buildProsecutionTrack(
			makeApp({ type_of_invention: { id: 1, name: 'Patent' } }),
			TODAY
		);
		expect(patent.inventionType).toBe('Patent');
		expect(patent.subtitle).toContain('20-year term');
		expect(patent.milestones.map((m) => m.id)).toEqual([
			'recorded',
			'filed',
			'formality-exam',
			'substantive-exam',
			'published',
			'deadline',
			'grant'
		]);
		expect(patent.milestones.map((m) => m.label)).toEqual([
			'Intake & Drafting',
			'Filing & Accordance',
			'Formality Exam',
			'Substantive Exam',
			'e-Gazette Publication',
			'Statutory Deadline',
			'Letters Patent'
		]);

		const um = buildProsecutionTrack(
			makeApp({ type_of_invention: { id: 2, name: 'Utility Model' } }),
			TODAY
		);
		expect(um.inventionType).toBe('Utility Model');
		expect(um.subtitle).toContain('7-year term');
		expect(um.milestones.map((m) => m.id)).toEqual([
			'recorded',
			'filed',
			'formality-exam',
			'published',
			'deadline',
			'grant'
		]);
		expect(um.milestones.map((m) => m.label)).toEqual([
			'Intake & Drafting',
			'UM Filing',
			'Formality & Registrability',
			'Adverse Info Publication',
			'Statutory Deadline',
			'UM Registration'
		]);

		const id = buildProsecutionTrack(
			makeApp({ type_of_invention: { id: 3, name: 'Industrial Design' } }),
			TODAY
		);
		expect(id.inventionType).toBe('Industrial Design');
		expect(id.subtitle).toContain('5-year renewable');
		expect(id.milestones.map((m) => m.id)).toEqual([
			'recorded',
			'filed',
			'formality-exam',
			'published',
			'deadline',
			'grant'
		]);
		expect(id.milestones.map((m) => m.label)).toEqual([
			'Design Intake',
			'Design Filing',
			'Drawing Formality Review',
			'Design Publication',
			'Statutory Deadline',
			'Design Registration'
		]);

		const tm = buildProsecutionTrack(
			makeApp({ type_of_invention: { id: 4, name: 'Trademark' } }),
			TODAY
		);
		expect(tm.inventionType).toBe('Trademark');
		expect(tm.subtitle).toContain('Opposition & DAU');
		expect(tm.milestones.map((m) => m.id)).toEqual([
			'recorded',
			'filed',
			'examination',
			'published',
			'deadline',
			'grant',
			'dau-maintenance'
		]);
		expect(tm.milestones.map((m) => m.label)).toEqual([
			'Clearance & Intake',
			'Mark Filing',
			'Substantive Exam',
			'30-Day Opposition',
			'Statutory Deadline',
			'TM Registration',
			'DAU Maintenance'
		]);

		const cr = buildProsecutionTrack(
			makeApp({ type_of_invention: { id: 5, name: 'Copyright' } }),
			TODAY
		);
		expect(cr.inventionType).toBe('Copyright');
		expect(cr.subtitle).toContain('CORDS');
		expect(cr.milestones.map((m) => m.id)).toEqual([
			'recorded',
			'filed',
			'assessment',
			'deadline',
			'grant'
		]);
		expect(cr.milestones.map((m) => m.label)).toEqual([
			'Work Preparation',
			'CORDS Filing',
			'Formal Assessment & SOA',
			'Statutory Deadline',
			'eCertificate Issued'
		]);
	});

	it('falls back to Patent when type_of_invention is null or unrecognized', () => {
		const missing = buildProsecutionTrack(makeApp({ type_of_invention: null }), TODAY);
		const unknown = buildProsecutionTrack(
			makeApp({ type_of_invention: { id: 99, name: 'Trade Secret' } }),
			TODAY
		);
		expect(missing.inventionType).toBe('Patent');
		expect(unknown.inventionType).toBe('Patent');
		expect(missing.milestones.map((m) => m.id)).toHaveLength(7);
		expect(unknown.milestones.map((m) => m.id)).toHaveLength(7);
	});

	it('progresses Patent Formality vs. Substantive Exam based on office actions and mailing_date', () => {
		const examStart = buildProsecutionMilestones(makeApp({ status: 'Examination' }), TODAY);
		expect(examStart.find((m) => m.id === 'filed')?.state).toBe('done');
		expect(examStart.find((m) => m.id === 'formality-exam')?.state).toBe('current');
		expect(examStart.find((m) => m.id === 'substantive-exam')?.state).toBe('upcoming');

		const formalityDone = buildProsecutionMilestones(
			makeApp({
				status: 'Examination',
				mailing_date: '2026-04-10',
				type_of_office_action: { id: 3, name: 'Formality Examination Report' }
			}),
			TODAY
		);
		const formalityNode = formalityDone.find((m) => m.id === 'formality-exam');
		expect(formalityNode?.state).toBe('done');
		expect(formalityNode?.detail).toBe('Formality Examination Report');
		expect(formalityNode?.date).toBe('2026-04-10');
		expect(formalityDone.find((m) => m.id === 'substantive-exam')?.state).toBe('current');

		const substantiveCurrent = buildProsecutionMilestones(
			makeApp({
				status: 'Examination',
				type_of_office_action: { id: 6, name: 'Substantive Examination Report' }
			}),
			TODAY
		);
		expect(substantiveCurrent.find((m) => m.id === 'formality-exam')?.state).toBe('done');
		expect(substantiveCurrent.find((m) => m.id === 'substantive-exam')?.state).toBe('current');
		expect(substantiveCurrent.find((m) => m.id === 'substantive-exam')?.detail).toBe(
			'Substantive Examination Report'
		);

		const substantiveDone = buildProsecutionMilestones(
			makeApp({
				status: 'Examination',
				mailing_date: '2026-05-01',
				type_of_office_action: { id: 6, name: 'Substantive Examination Report' }
			}),
			TODAY
		);
		expect(substantiveDone.find((m) => m.id === 'substantive-exam')?.state).toBe('done');
		expect(substantiveDone.find((m) => m.id === 'substantive-exam')?.date).toBe('2026-05-01');
	});

	it('transitions Trademark DAU Maintenance from upcoming to current at Grant and done at Completed', () => {
		const beforeGrant = buildProsecutionMilestones(
			makeApp({ type_of_invention: { id: 4, name: 'Trademark' }, status: 'Publication' }),
			TODAY
		);
		expect(beforeGrant.find((m) => m.id === 'dau-maintenance')?.state).toBe('upcoming');
		expect(beforeGrant.find((m) => m.id === 'dau-maintenance')?.label).toBe('DAU Maintenance');

		const atGrant = buildProsecutionMilestones(
			makeApp({ type_of_invention: { id: 4, name: 'Trademark' }, status: 'Grant' }),
			TODAY
		);
		expect(atGrant.find((m) => m.id === 'grant')?.state).toBe('done');
		expect(atGrant.find((m) => m.id === 'dau-maintenance')?.state).toBe('current');

		const atCompleted = buildProsecutionMilestones(
			makeApp({ type_of_invention: { id: 4, name: 'Trademark' }, status: 'Completed' }),
			TODAY
		);
		expect(atCompleted.find((m) => m.id === 'dau-maintenance')?.state).toBe('done');
		expect(atCompleted.find((m) => m.id === 'dau-maintenance')?.label).toBe('Completed');
	});

	it('handles legacy Copyright rows in Publication status without a Publication node', () => {
		const crPub = buildProsecutionMilestones(
			makeApp({ type_of_invention: { id: 5, name: 'Copyright' }, status: 'Publication' }),
			TODAY
		);
		expect(crPub.find((m) => m.id === 'published')).toBeUndefined();
		expect(crPub.find((m) => m.id === 'recorded')?.state).toBe('done');
		expect(crPub.find((m) => m.id === 'filed')?.state).toBe('done');
		expect(crPub.find((m) => m.id === 'assessment')?.state).toBe('done');
		expect(crPub.find((m) => m.id === 'grant')?.state).toBe('upcoming');
	});

	it('surfaces examination office actions on Utility Model Formality & Registrability', () => {
		const um = buildProsecutionMilestones(
			makeApp({
				type_of_invention: { id: 2, name: 'Utility Model' },
				status: 'Examination',
				mailing_date: '2026-05-12',
				type_of_office_action: { id: 7, name: 'Subsequent Substantive Examination Report' }
			}),
			TODAY
		);
		const node = um.find((m) => m.id === 'formality-exam');
		expect(node?.detail).toBe('Subsequent Substantive Examination Report');
		expect(node?.state).toBe('done');
	});

	it('attaches pre_protection_status to recorded and maps all 18 office actions to a milestone', () => {
		const withPreProtection = buildProsecutionMilestones(
			makeApp({ pre_protection_status: { id: 3, name: 'For drafting' } }),
			TODAY
		);
		expect(withPreProtection.find((m) => m.id === 'recorded')?.detail).toBe('For drafting');

		const ALL_OFFICE_ACTIONS = [
			'Acknowledgement and Accordance of Filing Date',
			'Registrability Report',
			'Formality Examination Report',
			'Subsequent Formality Examination Report',
			'Notice of Publication',
			'Substantive Examination Report',
			'Subsequent Substantive Examination Report',
			'Notice of Withdrawal',
			'Notice of Revival',
			'Notice of Allowance',
			'Issuance of Registration Certificate',
			'Issuance of LP Certificate',
			'Supplementary Office Action',
			'Notice of UM Conversion',
			'Notice to Pay Annual Fee',
			'Notice of Incomplete Application',
			'Notice of Denial Request',
			'Completion of Final Requirements'
		];

		for (const [index, name] of ALL_OFFICE_ACTIONS.entries()) {
			const milestones = buildProsecutionMilestones(
				makeApp({ type_of_office_action: { id: index + 1, name } }),
				TODAY
			);
			const attached = milestones.filter((m) => m.detail === name);
			expect(attached).toHaveLength(1);
		}
	});

	it('flags the statutory deadline current/overdue/done/upcoming by urgency', () => {
		const future = buildProsecutionMilestones(makeApp({ deadline: '2026-08-20' }), TODAY);
		expect(future.find((m) => m.id === 'deadline')?.state).toBe('current');

		const past = buildProsecutionMilestones(makeApp({ deadline: '2026-08-01' }), TODAY);
		expect(past.find((m) => m.id === 'deadline')?.state).toBe('overdue');

		const done = buildProsecutionMilestones(
			makeApp({ deadline: '2026-08-01', status: 'Completed' }),
			TODAY
		);
		expect(done.find((m) => m.id === 'deadline')?.state).toBe('done');

		const unset = buildProsecutionMilestones(makeApp(), TODAY);
		expect(unset.find((m) => m.id === 'deadline')?.state).toBe('upcoming');
	});

	it('labels the Patent final node Completed only for completed cases', () => {
		const completed = buildProsecutionMilestones(makeApp({ status: 'Completed' }), TODAY);
		expect(completed.find((m) => m.id === 'grant')?.label).toBe('Completed');

		const granted = buildProsecutionMilestones(makeApp({ status: 'Grant' }), TODAY);
		expect(granted.find((m) => m.id === 'grant')?.label).toBe('Letters Patent');
	});
});

describe('getUpcomingTasks', () => {
	it('drops completed and undated tasks', () => {
		const tasks = [
			makeTask({ due_date: '2026-08-10', is_completed: true }),
			makeTask({ due_date: null }),
			makeTask({ due_date: '2026-08-12' })
		];
		const upcoming = getUpcomingTasks(tasks, TODAY);
		expect(upcoming).toHaveLength(1);
		expect(upcoming[0].task.due_date).toBe('2026-08-12');
	});

	it('sorts soonest first (overdue leads) and maps urgency', () => {
		const tasks = [
			makeTask({ due_date: '2026-08-20' }),
			makeTask({ due_date: '2026-08-01' }),
			makeTask({ due_date: '2026-08-08' })
		];
		const upcoming = getUpcomingTasks(tasks, TODAY);
		expect(upcoming.map((u) => u.task.due_date)).toEqual([
			'2026-08-01',
			'2026-08-08',
			'2026-08-20'
		]);
		expect(upcoming.map((u) => u.urgency)).toEqual(['overdue', 'today', 'later']);
	});

	it('caps the strip at the limit', () => {
		const tasks = Array.from({ length: 6 }, (_, i) =>
			makeTask({ due_date: `2026-08-${String(10 + i).padStart(2, '0')}` })
		);
		expect(getUpcomingTasks(tasks, TODAY, 4)).toHaveLength(4);
	});
});
