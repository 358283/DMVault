import { APPLICATION_STATUS, type IpApplication } from './types';
import { normalizeInventionType, type KnownInventionType } from './status-requirements';
import type { ApplicationTask } from '$lib/features/timeline/types';
import {
	getDeadlineUrgency,
	getTaskUrgency,
	type DeadlineUrgency
} from '$lib/features/timeline/helpers';

/**
 * Pure builders for the prosecution timeline on the application detail page.
 * Each IP type follows its IPOPHL (RA 8293) formality/examination lifecycle
 * derived from the record's status, type_of_invention, office action, and
 * date fields without altering the shared database status enum.
 */

export type MilestoneState = 'done' | 'current' | 'upcoming' | 'overdue';

export interface ProsecutionMilestone {
	id: string;
	label: string;
	/** Short IPOPHL explanation of this prosecution stage shown in tooltips. */
	description: string;
	/** Secondary context line (e.g. office action or pre-protection status). */
	detail: string | null;
	/** ISO date/timestamp when recorded; null when not yet set. */
	date: string | null;
	state: MilestoneState;
	/** True for the statutory deadline node (renders the countdown badge). */
	isDeadline: boolean;
}

export interface ProsecutionTrackInfo {
	inventionType: KnownInventionType;
	subtitle: string;
	milestones: ProsecutionMilestone[];
}

export type ProsecutionApplicationInput = Pick<
	IpApplication,
	| 'created_at'
	| 'filling_date'
	| 'mailing_date'
	| 'publication_date'
	| 'deadline'
	| 'status'
	| 'type_of_office_action'
> & {
	type_of_invention?: IpApplication['type_of_invention'];
	pre_protection_status?: IpApplication['pre_protection_status'];
};

export interface UpcomingTask {
	task: ApplicationTask;
	urgency: DeadlineUrgency;
}

const FILING_INDEX = APPLICATION_STATUS.indexOf('Filing');
const EXAMINATION_INDEX = APPLICATION_STATUS.indexOf('Examination');
const PUBLICATION_INDEX = APPLICATION_STATUS.indexOf('Publication');
const GRANT_INDEX = APPLICATION_STATUS.indexOf('Grant');

const FILING_OFFICE_ACTIONS: ReadonlySet<string> = new Set([
	'Acknowledgement and Accordance of Filing Date',
	'Notice of Incomplete Application'
]);

const FORMALITY_OFFICE_ACTIONS: ReadonlySet<string> = new Set([
	'Formality Examination Report',
	'Subsequent Formality Examination Report'
]);

const SUBSTANTIVE_OFFICE_ACTIONS: ReadonlySet<string> = new Set([
	'Substantive Examination Report',
	'Subsequent Substantive Examination Report',
	'Registrability Report',
	'Supplementary Office Action',
	'Notice of UM Conversion',
	'Notice of Revival',
	'Notice of Withdrawal',
	'Notice of Denial Request'
]);

const PUBLICATION_OFFICE_ACTIONS: ReadonlySet<string> = new Set(['Notice of Publication']);

const GRANT_OFFICE_ACTIONS: ReadonlySet<string> = new Set([
	'Notice of Allowance',
	'Completion of Final Requirements',
	'Issuance of Registration Certificate',
	'Issuance of LP Certificate',
	'Notice to Pay Annual Fee'
]);

function resolveDeadlineState(
	deadline: string | null,
	status: IpApplication['status'],
	todayISO: string
): MilestoneState {
	if (!deadline) return 'upcoming';
	if (status === 'Completed') return 'done';
	return getDeadlineUrgency(deadline, status, todayISO) === 'overdue' ? 'overdue' : 'current';
}

function resolveFiledState(fillingDate: string | null, statusIndex: number): MilestoneState {
	if (fillingDate !== null || statusIndex >= EXAMINATION_INDEX) return 'done';
	return statusIndex === FILING_INDEX ? 'current' : 'upcoming';
}

function resolvePublishedState(
	publicationDate: string | null,
	statusIndex: number
): MilestoneState {
	if (publicationDate !== null || statusIndex >= GRANT_INDEX) return 'done';
	return statusIndex === PUBLICATION_INDEX ? 'current' : 'upcoming';
}

interface TrackContext {
	app: ProsecutionApplicationInput;
	oa: string | null;
	statusIndex: number;
	completed: boolean;
	deadlineState: MilestoneState;
	preProtection: string | null;
	isFilingOa: boolean;
	isFormalityOa: boolean;
	isSubstantiveOa: boolean;
	isPubOa: boolean;
	isGrantOa: boolean;
}

function createTrackContext(app: ProsecutionApplicationInput, todayISO: string): TrackContext {
	const oa = app.type_of_office_action?.name?.trim() || null;
	return {
		app,
		oa,
		statusIndex: APPLICATION_STATUS.indexOf(app.status),
		completed: app.status === 'Completed',
		deadlineState: resolveDeadlineState(app.deadline, app.status, todayISO),
		preProtection: app.pre_protection_status?.name ?? null,
		isFilingOa: oa !== null && FILING_OFFICE_ACTIONS.has(oa),
		isFormalityOa: oa !== null && FORMALITY_OFFICE_ACTIONS.has(oa),
		isSubstantiveOa: oa !== null && SUBSTANTIVE_OFFICE_ACTIONS.has(oa),
		isPubOa: oa !== null && PUBLICATION_OFFICE_ACTIONS.has(oa),
		isGrantOa: oa !== null && GRANT_OFFICE_ACTIONS.has(oa)
	};
}

function resolveSingleExam(ctx: TrackContext): {
	date: string | null;
	detail: string | null;
	state: MilestoneState;
} {
	const { app, oa, statusIndex, isFilingOa, isFormalityOa, isSubstantiveOa, isPubOa, isGrantOa } =
		ctx;
	const isExamOa = isFormalityOa || isSubstantiveOa;
	const isNonExamOa = isFilingOa || isPubOa || isGrantOa;
	const date = isExamOa || (!isNonExamOa && app.mailing_date !== null) ? app.mailing_date : null;
	const detail = isExamOa ? oa : null;

	let state: MilestoneState = 'upcoming';
	if (date !== null || statusIndex >= PUBLICATION_INDEX) {
		state = 'done';
	} else if (statusIndex === EXAMINATION_INDEX || isExamOa) {
		state = 'current';
	}

	return { date, detail, state };
}

function buildPatentTrack(ctx: TrackContext): ProsecutionTrackInfo {
	const {
		app,
		oa,
		statusIndex,
		completed,
		deadlineState,
		preProtection,
		isFilingOa,
		isFormalityOa,
		isSubstantiveOa,
		isPubOa,
		isGrantOa
	} = ctx;
	const isNonExamOa = isFilingOa || isPubOa || isGrantOa;
	const isGenericMailingDate = app.mailing_date !== null && oa === null;
	const isUnbucketedOaWithDate = !isFormalityOa && !isNonExamOa && app.mailing_date !== null;

	let formalityState: MilestoneState = 'upcoming';
	if (
		statusIndex >= PUBLICATION_INDEX ||
		isSubstantiveOa ||
		(isFormalityOa && app.mailing_date !== null) ||
		isGenericMailingDate
	) {
		formalityState = 'done';
	} else if (statusIndex === EXAMINATION_INDEX || isFormalityOa) {
		formalityState = 'current';
	}

	let substantiveState: MilestoneState = 'upcoming';
	if (
		statusIndex >= PUBLICATION_INDEX ||
		(isSubstantiveOa && app.mailing_date !== null) ||
		isUnbucketedOaWithDate
	) {
		substantiveState = 'done';
	} else if (
		isSubstantiveOa ||
		(statusIndex === EXAMINATION_INDEX && isFormalityOa && app.mailing_date !== null)
	) {
		substantiveState = 'current';
	}

	return {
		inventionType: 'Patent',
		subtitle: 'Invention Patent · 20-year term · Formality & Substantive Exam',
		milestones: [
			{
				id: 'recorded',
				label: 'Intake & Drafting',
				description:
					'Client intake, prior-art assessment, and patent specification/claims drafting.',
				detail: preProtection,
				date: app.created_at,
				state: 'done',
				isDeadline: false
			},
			{
				id: 'filed',
				label: 'Filing & Accordance',
				description:
					'Application submitted via eInventionFile to secure an official IPOPHL filing date.',
				detail: isFilingOa ? oa : null,
				date: app.filling_date,
				state: resolveFiledState(app.filling_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'formality-exam',
				label: 'Formality Exam',
				description:
					'IPOPHL Bureau of Patents administrative, formatting, and fee completeness review.',
				detail: isFormalityOa ? oa : null,
				date: isFormalityOa ? app.mailing_date : null,
				state: formalityState,
				isDeadline: false
			},
			{
				id: 'substantive-exam',
				label: 'Substantive Exam',
				description:
					'Merit review for novelty, inventive step, and industrial applicability (RA 8293).',
				detail: isSubstantiveOa ? oa : null,
				date: isSubstantiveOa || isUnbucketedOaWithDate ? app.mailing_date : null,
				state: substantiveState,
				isDeadline: false
			},
			{
				id: 'published',
				label: 'e-Gazette Publication',
				description:
					'Published in the IPOPHL e-Gazette for public notice and third-party observations.',
				detail: isPubOa ? oa : null,
				date: app.publication_date,
				state: resolvePublishedState(app.publication_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'deadline',
				label: 'Statutory Deadline',
				description:
					'Active IPOPHL statutory response, Request for Substantive Exam, or annuity deadline.',
				detail: null,
				date: app.deadline,
				state: deadlineState,
				isDeadline: true
			},
			{
				id: 'grant',
				label: completed ? 'Completed' : 'Letters Patent',
				description: completed
					? 'Letters Patent issued and case closed; track 5th-year onward annual fees.'
					: 'Notice of Allowance, final issuance fee settlement, and Letters Patent grant (20-year term).',
				detail: isGrantOa ? oa : null,
				date: null,
				state: statusIndex >= GRANT_INDEX ? 'done' : 'upcoming',
				isDeadline: false
			}
		]
	};
}

function buildUtilityModelTrack(ctx: TrackContext): ProsecutionTrackInfo {
	const {
		app,
		oa,
		statusIndex,
		completed,
		deadlineState,
		preProtection,
		isFilingOa,
		isPubOa,
		isGrantOa
	} = ctx;
	const exam = resolveSingleExam(ctx);

	return {
		inventionType: 'Utility Model',
		subtitle: 'Utility Model · 7-year term · Formality Exam (no substantive exam)',
		milestones: [
			{
				id: 'recorded',
				label: 'Intake & Drafting',
				description: 'Client disclosure review and technical claims/description preparation.',
				detail: preProtection,
				date: app.created_at,
				state: 'done',
				isDeadline: false
			},
			{
				id: 'filed',
				label: 'UM Filing',
				description: 'Utility Model application submitted via eUMfile to accord a filing date.',
				detail: isFilingOa ? oa : null,
				date: app.filling_date,
				state: resolveFiledState(app.filling_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'formality-exam',
				label: 'Formality & Registrability',
				description:
					'Formality compliance review and optional Registrability Report (no mandatory substantive exam under RA 8293).',
				detail: exam.detail,
				date: exam.date,
				state: exam.state,
				isDeadline: false
			},
			{
				id: 'published',
				label: 'Adverse Info Publication',
				description:
					'Published in the IPOPHL e-Gazette opening the 1-month verified adverse information window.',
				detail: isPubOa ? oa : null,
				date: app.publication_date,
				state: resolvePublishedState(app.publication_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'deadline',
				label: 'Statutory Deadline',
				description: 'Active IPOPHL formality compliance or fee settlement deadline.',
				detail: null,
				date: app.deadline,
				state: deadlineState,
				isDeadline: true
			},
			{
				id: 'grant',
				label: completed ? 'Completed' : 'UM Registration',
				description: completed
					? 'Utility Model registered and case closed (7-year non-renewable term).'
					: 'Issuance of Certificate of Utility Model Registration (7-year non-renewable term).',
				detail: isGrantOa ? oa : null,
				date: null,
				state: statusIndex >= GRANT_INDEX ? 'done' : 'upcoming',
				isDeadline: false
			}
		]
	};
}

function buildIndustrialDesignTrack(ctx: TrackContext): ProsecutionTrackInfo {
	const {
		app,
		oa,
		statusIndex,
		completed,
		deadlineState,
		preProtection,
		isFilingOa,
		isPubOa,
		isGrantOa
	} = ctx;
	const exam = resolveSingleExam(ctx);

	return {
		inventionType: 'Industrial Design',
		subtitle: 'Industrial Design · 5-year renewable · Formality & Design Registration',
		milestones: [
			{
				id: 'recorded',
				label: 'Design Intake',
				description:
					'Multi-view design drawings, article indication, and creator brief preparation.',
				detail: preProtection,
				date: app.created_at,
				state: 'done',
				isDeadline: false
			},
			{
				id: 'filed',
				label: 'Design Filing',
				description: 'Industrial Design application and formal views submitted via eIDfile.',
				detail: isFilingOa ? oa : null,
				date: app.filling_date,
				state: resolveFiledState(app.filling_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'formality-exam',
				label: 'Drawing Formality Review',
				description:
					'Formality examination of multi-view representations and optional Registrability Report.',
				detail: exam.detail,
				date: exam.date,
				state: exam.state,
				isDeadline: false
			},
			{
				id: 'published',
				label: 'Design Publication',
				description: 'Published in the IPOPHL e-Gazette for third-party adverse information.',
				detail: isPubOa ? oa : null,
				date: app.publication_date,
				state: resolvePublishedState(app.publication_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'deadline',
				label: 'Statutory Deadline',
				description: 'Active IPOPHL compliance or renewal deadline.',
				detail: null,
				date: app.deadline,
				state: deadlineState,
				isDeadline: true
			},
			{
				id: 'grant',
				label: completed ? 'Completed' : 'Design Registration',
				description: completed
					? 'Industrial Design registered and case closed (renewable up to 15 years).'
					: 'Certificate of Industrial Design Registration (5-year term, renewable twice up to 15 years).',
				detail: isGrantOa ? oa : null,
				date: null,
				state: statusIndex >= GRANT_INDEX ? 'done' : 'upcoming',
				isDeadline: false
			}
		]
	};
}

function buildTrademarkTrack(ctx: TrackContext): ProsecutionTrackInfo {
	const {
		app,
		oa,
		statusIndex,
		completed,
		deadlineState,
		preProtection,
		isFilingOa,
		isPubOa,
		isGrantOa
	} = ctx;
	const exam = resolveSingleExam(ctx);

	return {
		inventionType: 'Trademark',
		subtitle: 'Trademark · 10-year renewable · Substantive Exam, Opposition & DAU',
		milestones: [
			{
				id: 'recorded',
				label: 'Clearance & Intake',
				description:
					'Preliminary mark clearance search, representation prep, and Nice classification.',
				detail: preProtection,
				date: app.created_at,
				state: 'done',
				isDeadline: false
			},
			{
				id: 'filed',
				label: 'Mark Filing',
				description: 'Trademark application filed via eTMfile under the first-to-file system.',
				detail: isFilingOa ? oa : null,
				date: app.filling_date,
				state: resolveFiledState(app.filling_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'examination',
				label: 'Substantive Exam',
				description:
					'Absolute and relative registrability review for distinctiveness and prior mark conflicts.',
				detail: exam.detail,
				date: exam.date,
				state: exam.state,
				isDeadline: false
			},
			{
				id: 'published',
				label: '30-Day Opposition',
				description:
					'IPOPHL e-Gazette publication opening the 30-day third-party Notice of Opposition period.',
				detail: isPubOa ? oa : null,
				date: app.publication_date,
				state: resolvePublishedState(app.publication_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'deadline',
				label: 'Statutory Deadline',
				description:
					'Active IPOPHL response, opposition, or Declaration of Actual Use (DAU) deadline.',
				detail: null,
				date: app.deadline,
				state: deadlineState,
				isDeadline: true
			},
			{
				id: 'grant',
				label: 'TM Registration',
				description:
					'Certificate of Trademark Registration issued (valid 10 years, renewable indefinitely).',
				detail: isGrantOa ? oa : null,
				date: null,
				state: statusIndex >= GRANT_INDEX ? 'done' : 'upcoming',
				isDeadline: false
			},
			{
				id: 'dau-maintenance',
				label: completed ? 'Completed' : 'DAU Maintenance',
				description:
					'Mandatory Declaration of Actual Use (3rd-year, 5th-year, and 10-year renewal filings).',
				detail: null,
				date: null,
				state: completed ? 'done' : statusIndex === GRANT_INDEX ? 'current' : 'upcoming',
				isDeadline: false
			}
		]
	};
}

function buildCopyrightTrack(ctx: TrackContext): ProsecutionTrackInfo {
	const { app, oa, statusIndex, completed, deadlineState, preProtection, isFilingOa, isGrantOa } =
		ctx;
	const exam = resolveSingleExam(ctx);

	return {
		inventionType: 'Copyright',
		subtitle: 'Copyright · Bureau of Copyright (CORDS) · Deposit & eCertificate',
		milestones: [
			{
				id: 'recorded',
				label: 'Work Preparation',
				description:
					'Compilation of digital deposit copy, application form, and affidavit of ownership.',
				detail: preProtection,
				date: app.created_at,
				state: 'done',
				isDeadline: false
			},
			{
				id: 'filed',
				label: 'CORDS Filing',
				description:
					'Electronic deposit submitted via the IPOPHL Copyright Online Registration and Deposit System (CORDS).',
				detail: isFilingOa ? oa : null,
				date: app.filling_date,
				state: resolveFiledState(app.filling_date, statusIndex),
				isDeadline: false
			},
			{
				id: 'assessment',
				label: 'Formal Assessment & SOA',
				description:
					'Bureau of Copyright completeness verification, Electronic Statement of Account (E-SOA), and fee confirmation.',
				detail: exam.detail,
				date: exam.date,
				state: exam.state,
				isDeadline: false
			},
			{
				id: 'deadline',
				label: 'Statutory Deadline',
				description: 'Active E-SOA payment or compliance deadline.',
				detail: null,
				date: app.deadline,
				state: deadlineState,
				isDeadline: true
			},
			{
				id: 'grant',
				label: completed ? 'Completed' : 'eCertificate Issued',
				description: completed
					? 'Copyright registration completed and eCertificate delivered to client.'
					: 'eCertificate of Copyright Registration and Deposit issued (no pre-grant opposition publication).',
				detail: isGrantOa ? oa : null,
				date: null,
				state: statusIndex >= GRANT_INDEX ? 'done' : 'upcoming',
				isDeadline: false
			}
		]
	};
}

export function buildProsecutionTrack(
	app: ProsecutionApplicationInput,
	todayISO: string
): ProsecutionTrackInfo {
	const inventionType = normalizeInventionType(app.type_of_invention?.name);
	const ctx = createTrackContext(app, todayISO);

	switch (inventionType) {
		case 'Utility Model':
			return buildUtilityModelTrack(ctx);
		case 'Industrial Design':
			return buildIndustrialDesignTrack(ctx);
		case 'Trademark':
			return buildTrademarkTrack(ctx);
		case 'Copyright':
			return buildCopyrightTrack(ctx);
		case 'Patent':
		default:
			return buildPatentTrack(ctx);
	}
}

export function buildProsecutionMilestones(
	app: ProsecutionApplicationInput,
	todayISO: string
): ProsecutionMilestone[] {
	return buildProsecutionTrack(app, todayISO).milestones;
}

/**
 * Open tasks with a due date, soonest first (overdue dates sort earliest, so
 * the most urgent chips always lead), capped at `limit` for the strip.
 */
export function getUpcomingTasks(
	tasks: ApplicationTask[],
	todayISO: string,
	limit = 4
): UpcomingTask[] {
	return tasks
		.filter(
			(task): task is ApplicationTask & { due_date: string } =>
				!task.is_completed && task.due_date !== null
		)
		.sort((a, b) => a.due_date.localeCompare(b.due_date))
		.slice(0, limit)
		.map((task) => ({ task, urgency: getTaskUrgency(task, todayISO) }));
}
