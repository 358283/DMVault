import { describe, expect, it } from 'vitest';
import { APPLICATION_STATUS } from './types';
import { FILE_CATEGORIES } from '$lib/features/files/types';
import {
	evaluateDocumentRequirements,
	getOfficeActionHint,
	getStatusDocumentRequirements,
	isForwardStatusTransition,
	isValidRequirementCategory,
	type ExistingApplicationFile
} from './status-requirements';

const INVENTION_TYPES = [
	'Patent',
	'Utility Model',
	'Industrial Design',
	'Trademark',
	'Copyright'
] as const;

const APP_ID = 'b47ac10b-58cc-4372-a567-0e02b2c3d479';

function makeExisting(
	category: ExistingApplicationFile['category'],
	fileName = 'doc.pdf'
): ExistingApplicationFile {
	return {
		file_id: crypto.randomUUID(),
		application_id: APP_ID,
		file_name: fileName,
		category
	};
}

describe('getStatusDocumentRequirements', () => {
	it('maps every status and invention type to valid DB file categories', () => {
		for (const status of APPLICATION_STATUS) {
			for (const type of INVENTION_TYPES) {
				const summary = getStatusDocumentRequirements(status, type);
				for (const item of [...summary.required, ...summary.optional]) {
					expect(FILE_CATEGORIES).toContain(item.category);
					expect(isValidRequirementCategory(item.category)).toBe(true);
				}
			}
		}
	});

	it('falls back to Patent requirements when invention type is missing or unknown', () => {
		const patentFiling = getStatusDocumentRequirements('Filing', 'Patent');
		expect(getStatusDocumentRequirements('Filing', null)).toEqual(patentFiling);
		expect(getStatusDocumentRequirements('Filing', 'Unknown Type')).toEqual(patentFiling);
	});

	it('exempts Copyright from Publication e-Gazette requirements', () => {
		const copyrightPub = getStatusDocumentRequirements('Publication', 'Copyright');
		expect(copyrightPub.required).toHaveLength(0);
		expect(copyrightPub.note).toBeTruthy();

		const patentPub = getStatusDocumentRequirements('Publication', 'Patent');
		expect(patentPub.required.map((r) => r.category)).toEqual(['Official Action']);
	});

	it('requires Specification, Claims, and Formality for Patent Filing', () => {
		const summary = getStatusDocumentRequirements('Filing', 'Patent');
		expect(summary.required.map((r) => r.category)).toEqual([
			'Specification',
			'Claims',
			'Formality'
		]);
	});
});

describe('isForwardStatusTransition', () => {
	it('returns true only when target status is strictly later in the pipeline', () => {
		expect(isForwardStatusTransition('Client Intake', 'Drafting')).toBe(true);
		expect(isForwardStatusTransition('Client Intake', 'Filing')).toBe(true);
		expect(isForwardStatusTransition('Drafting', 'Drafting')).toBe(false);
		expect(isForwardStatusTransition('Examination', 'Drafting')).toBe(false);
		expect(isForwardStatusTransition('Completed', 'Grant')).toBe(false);
	});
});

describe('evaluateDocumentRequirements', () => {
	it('blocks forward transition when required categories are missing', () => {
		const result = evaluateDocumentRequirements({
			currentStatus: 'Client Intake',
			targetStatus: 'Filing',
			inventionTypeName: 'Patent',
			existingFiles: []
		});

		expect(result.enforced).toBe(true);
		expect(result.satisfied).toBe(false);
		expect(result.missing.map((m) => m.category)).toEqual(['Specification', 'Claims', 'Formality']);
	});

	it('satisfies slots using existing vault files combined with newly staged files', () => {
		const partial = evaluateDocumentRequirements({
			currentStatus: 'Drafting',
			targetStatus: 'Filing',
			inventionTypeName: 'Patent',
			existingFiles: [makeExisting('Specification', 'spec-v1.pdf')],
			stagedCategories: ['Claims']
		});

		expect(partial.enforced).toBe(true);
		expect(partial.satisfied).toBe(false);
		expect(partial.missing.map((m) => m.category)).toEqual(['Formality']);
		expect(partial.fulfilledByExisting['filing-spec']).toHaveLength(1);

		const complete = evaluateDocumentRequirements({
			currentStatus: 'Drafting',
			targetStatus: 'Filing',
			inventionTypeName: 'Patent',
			existingFiles: [makeExisting('Specification', 'spec-v1.pdf')],
			stagedCategories: ['Claims', 'Formality']
		});

		expect(complete.satisfied).toBe(true);
		expect(complete.missing).toHaveLength(0);
	});

	it('does not enforce required documents on backward transitions', () => {
		const result = evaluateDocumentRequirements({
			currentStatus: 'Examination',
			targetStatus: 'Drafting',
			inventionTypeName: 'Patent',
			existingFiles: []
		});

		expect(result.enforced).toBe(false);
		expect(result.satisfied).toBe(true);
		expect(result.missing).toHaveLength(0);
	});

	it('allows forward transitions to zero-requirement stages without uploads', () => {
		const completed = evaluateDocumentRequirements({
			currentStatus: 'Grant',
			targetStatus: 'Completed',
			inventionTypeName: 'Patent',
			existingFiles: []
		});
		expect(completed.enforced).toBe(true);
		expect(completed.satisfied).toBe(true);

		const copyrightPub = evaluateDocumentRequirements({
			currentStatus: 'Examination',
			targetStatus: 'Publication',
			inventionTypeName: 'Copyright',
			existingFiles: []
		});
		expect(copyrightPub.enforced).toBe(true);
		expect(copyrightPub.satisfied).toBe(true);
	});
});

describe('getOfficeActionHint', () => {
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

	it('returns contextual guidance for all 18 IPOPHL office actions', () => {
		for (const action of ALL_OFFICE_ACTIONS) {
			expect(getOfficeActionHint(action)).toBeTruthy();
		}
		expect(getOfficeActionHint(null)).toBeNull();
		expect(getOfficeActionHint('Unknown Action')).toBeNull();
	});
});
