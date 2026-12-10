import { z } from 'zod';
import { FILE_CATEGORIES, type FileCategory } from '$lib/features/files/types';
import { containsMarkup } from '$lib/utils/input-injection';

// ─── Wizard constants ─────────────────────────────────────────────────────────

export const STEP_LABELS = [
	'Client Information',
	'Application Details',
	'Documents',
	'Review & Submit'
] as const;

export const STEP_DESCRIPTIONS = [
	'Select an existing client or register a new one',
	'Describe the invention and its inventors',
	'Stage documents for encrypted upload',
	'Assign a team and confirm the intake'
] as const;

/**
 * Form-facing snapshot of one staged upload. `id` correlates the in-memory
 * File with its IndexedDB draft blob - it is never sent to the server.
 */
export interface StagedFile {
	id: string;
	file: File;
	category: FileCategory;
}

// ─── Server payload schema ────────────────────────────────────────────────────

/** New client record; `.strict()` rejects unexpected keys (mass-assignment guard). */
const NewClientSchema = z
	.object({
		is_individual: z.boolean(),
		first_name: z.string().trim().max(100),
		middle_name: z.string().trim().max(100),
		last_name: z.string().trim().max(100),
		email: z.email('Please enter a valid email address').max(255),
		mobile_number: z.string().trim().min(1, 'Mobile number is required').max(40),
		nationality: z.string().trim().min(1, 'Nationality is required').max(100),
		company_name: z.string().trim().max(255),
		company_address: z.string().trim().max(500)
	})
	.superRefine((data, ctx) => {
		if (data.is_individual) {
			if (!data.first_name) {
				ctx.addIssue({
					code: 'custom',
					path: ['first_name'],
					message: 'First name is required for individual clients'
				});
			}
			if (!data.last_name) {
				ctx.addIssue({
					code: 'custom',
					path: ['last_name'],
					message: 'Last name is required for individual clients'
				});
			}
		} else {
			if (!data.company_name) {
				ctx.addIssue({
					code: 'custom',
					path: ['company_name'],
					message: 'Company name is required for company clients'
				});
			}
			if (!data.company_address) {
				ctx.addIssue({
					code: 'custom',
					path: ['company_address'],
					message: 'Company address is required for company clients'
				});
			}
		}
	});

export const MAX_INVENTORS = 50;
export const MAX_CONTACT_DETAILS = 50;

const ApplicationPayloadSchema = z
	.object({
		title_of_invention: z.string().trim().min(1, 'Title is required').max(500),
		inventor_names: z.array(z.string().trim().min(1).max(200)).max(MAX_INVENTORS),
		contact_details: z.array(z.string().trim().min(1).max(200)).max(MAX_CONTACT_DETAILS),
		remarks: z.string().trim().max(5000).nullable(),
		type_of_invention_id: z.number().int().positive('Type of invention is required'),
		team_assigned: z.string().trim().min(1, 'Please select a team to assign').max(100)
	})
	.strict();

export const IntakeSubmissionSchema = z
	.object({
		client_id: z.uuid().nullable(),
		new_client: NewClientSchema.nullable(),
		application: ApplicationPayloadSchema
	})
	.strict();

export type IntakeSubmissionPayload = z.infer<typeof IntakeSubmissionSchema>;

// ─── Client-side form state shapes ────────────────────────────────────────────

export interface ClientFormState {
	clientId: string | null;
	isIndividual: boolean | null;
	firstName: string;
	middleName: string;
	lastName: string;
	email: string;
	mobileNumber: string;
	nationality: string;
	companyName: string;
	companyAddress: string;
}

export interface ApplicationFormState {
	titleOfInvention: string;
	typeOfInventionId: number | null;
	remarks: string;
	inventorNames: string[];
	contactDetails: string[];
	teamAssigned: string;
}

export function emptyClientForm(): ClientFormState {
	return {
		clientId: null,
		isIndividual: null,
		firstName: '',
		middleName: '',
		lastName: '',
		email: '',
		mobileNumber: '',
		nationality: '',
		companyName: '',
		companyAddress: ''
	};
}

export function emptyApplicationForm(): ApplicationFormState {
	return {
		titleOfInvention: '',
		typeOfInventionId: null,
		remarks: '',
		inventorNames: [],
		contactDetails: [],
		teamAssigned: ''
	};
}

/** Validates + shapes the client-side state into the strict server payload. */
export function buildSubmissionPayload(
	client: ClientFormState,
	application: ApplicationFormState
): IntakeSubmissionPayload {
	return {
		client_id: client.clientId,
		new_client: client.clientId
			? null
			: {
					is_individual: client.isIndividual ?? true,
					first_name: client.firstName.trim(),
					middle_name: client.middleName.trim(),
					last_name: client.lastName.trim(),
					email: client.email.trim(),
					mobile_number: client.mobileNumber.trim(),
					nationality: client.nationality.trim(),
					company_name: client.companyName.trim(),
					company_address: client.companyAddress.trim()
				},
		application: {
			title_of_invention: application.titleOfInvention.trim(),
			inventor_names: application.inventorNames.map((v) => v.trim()).filter(Boolean),
			contact_details: application.contactDetails.map((v) => v.trim()).filter(Boolean),
			remarks: application.remarks.trim() || null,
			type_of_invention_id: application.typeOfInventionId ?? 0,
			team_assigned: application.teamAssigned
		}
	};
}

// ─── Step validation metadata ─────────────────────────────────────────────────

export interface FieldIssue {
	/** Stable id of the input element to focus/scroll to. */
	fieldId: string;
	label: string;
}

/** Adds a field issue when `value` contains HTML/script-like markup. */
function pushMarkupIssue(
	issues: FieldIssue[],
	fieldId: string,
	label: string,
	value: string
): void {
	if (containsMarkup(value)) {
		issues.push({ fieldId, label: `${label} cannot contain HTML or script tags` });
	}
}

/**
 * Missing mandatory fields per step, computed from live form state.
 * This is the single source of truth for step completion, the Continue-gate,
 * and the inline error summary.
 */
export function getStepIssues(
	step: number,
	client: ClientFormState,
	application: ApplicationFormState,
	stagedFiles: StagedFile[],
	skipFiles: boolean
): FieldIssue[] {
	switch (step) {
		case 0: {
			if (client.clientId) return [];
			if (client.isIndividual === null) {
				return [{ fieldId: 'client-type-picker', label: 'Select a client type' }];
			}
			const issues: FieldIssue[] = [];
			if (client.isIndividual) {
				if (!client.firstName.trim())
					issues.push({ fieldId: 'first_name', label: 'First name is required' });
				if (!client.lastName.trim())
					issues.push({ fieldId: 'last_name', label: 'Last name is required' });
			} else {
				if (!client.companyName.trim())
					issues.push({ fieldId: 'company_name', label: 'Company name is required' });
				if (!client.companyAddress.trim())
					issues.push({ fieldId: 'company_address', label: 'Company address is required' });
			}
			if (!client.email.trim()) {
				issues.push({ fieldId: 'email', label: 'Email is required' });
			} else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(client.email.trim())) {
				issues.push({ fieldId: 'email', label: 'Enter a valid email address' });
			}
			if (!client.mobileNumber.trim())
				issues.push({ fieldId: 'mobile_number', label: 'Mobile number is required' });
			if (!client.nationality.trim())
				issues.push({ fieldId: 'nationality', label: 'Nationality is required' });

			pushMarkupIssue(issues, 'first_name', 'First name', client.firstName);
			pushMarkupIssue(issues, 'middle_name', 'Middle name', client.middleName);
			pushMarkupIssue(issues, 'last_name', 'Last name', client.lastName);
			pushMarkupIssue(issues, 'email', 'Email', client.email);
			pushMarkupIssue(issues, 'mobile_number', 'Mobile number', client.mobileNumber);
			pushMarkupIssue(issues, 'nationality', 'Nationality', client.nationality);
			pushMarkupIssue(issues, 'company_name', 'Company name', client.companyName);
			pushMarkupIssue(issues, 'company_address', 'Company address', client.companyAddress);
			return issues;
		}
		case 1: {
			const issues: FieldIssue[] = [];
			if (!application.titleOfInvention.trim())
				issues.push({ fieldId: 'title_of_invention', label: 'Title of invention is required' });
			if (!application.typeOfInventionId)
				issues.push({ fieldId: 'type_of_invention_id', label: 'Type of invention is required' });

			pushMarkupIssue(
				issues,
				'title_of_invention',
				'Title of invention',
				application.titleOfInvention
			);
			pushMarkupIssue(issues, 'remarks', 'Remarks', application.remarks);
			if (application.inventorNames.some((value) => containsMarkup(value))) {
				issues.push({
					fieldId: 'inventor_names',
					label: 'Inventor names cannot contain HTML or script tags'
				});
			}
			if (application.contactDetails.some((value) => containsMarkup(value))) {
				issues.push({
					fieldId: 'contact_details',
					label: 'Contact details cannot contain HTML or script tags'
				});
			}
			return issues;
		}
		case 2: {
			if (skipFiles || stagedFiles.length > 0) return [];
			return [
				{
					fieldId: 'documents-dropzone',
					label: 'Upload at least one document, or mark this step as skipped'
				}
			];
		}
		case 3: {
			if (application.teamAssigned) return [];
			return [{ fieldId: 'team-assigned-picker', label: 'Select a team to assign' }];
		}
		default:
			return [];
	}
}

// ─── Draft persistence shape ──────────────────────────────────────────────────

export const DRAFT_VERSION = 1;

/** JSON-serializable draft - File blobs live in IndexedDB, correlated by id. */
export interface IntakeDraft {
	version: number;
	savedAt: string;
	currentStep: number;
	maxVisitedStep: number;
	client: ClientFormState;
	application: ApplicationFormState;
	skipFiles: boolean;
	files: { id: string; name: string; size: number; type: string; category: FileCategory }[];
}

export { FILE_CATEGORIES };
export type { FileCategory };
