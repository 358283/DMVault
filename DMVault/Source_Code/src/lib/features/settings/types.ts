import { z } from 'zod';

/** Row of `api.company_settings` (singleton, id = 1). */
export const CompanySettingsSchema = z.object({
	id: z.number().int(),
	company_name: z.string(),
	registered_address: z.string(),
	tin: z.string(),
	vat_status: z.string(),
	contact_info: z.string(),
	printer_name: z.string().nullable(),
	printer_tin: z.string().nullable(),
	atp_number: z.string().nullable(),
	atp_date_issued: z.string().nullable(),
	updated_at: z.string()
});

export type CompanySettings = z.infer<typeof CompanySettingsSchema>;

/** The nine editable (history-tracked) company settings fields. */
export interface CompanySettingsFields {
	company_name: string;
	registered_address: string;
	tin: string;
	vat_status: string;
	contact_info: string;
	printer_name: string | null;
	printer_tin: string | null;
	atp_number: string | null;
	atp_date_issued: string | null;
}

/** VAT registration options offered by the editor. */
export const VAT_STATUSES = ['VAT Registered', 'Non-VAT Registered'] as const;

/**
 * Editable form state, all strings; '' means unset for optional fields.
 * Null conversion happens at the submit boundary (server action).
 */
export interface SettingsFormValues {
	company_name: string;
	registered_address: string;
	tin: string;
	vat_status: string;
	contact_info: string;
	printer_name: string;
	printer_tin: string;
	atp_number: string;
	atp_date_issued: string;
}

const TIN_PATTERN = /^\d{3}-\d{3}-\d{3}(-\d{3})?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Strict payload for the updateSettings action - a mass-assignment guard:
 * only these nine fields may ever be written to company_settings.
 */
export const UpdateCompanySettingsSchema = z
	.object({
		company_name: z.string().trim().min(1, 'Company name is required.').max(200),
		registered_address: z.string().trim().min(1, 'Registered address is required.').max(500),
		tin: z
			.string()
			.trim()
			.regex(TIN_PATTERN, 'TIN must be 9 or 12 digits (e.g., 000-000-000-000).'),
		vat_status: z.string().trim().min(1, 'VAT status is required.').max(50),
		contact_info: z.string().trim().min(1, 'Contact info is required.').max(200),
		printer_name: z.string().trim().max(200).nullable(),
		printer_tin: z
			.string()
			.trim()
			.regex(TIN_PATTERN, 'Printer TIN must be 9 or 12 digits (e.g., 000-000-000-000).')
			.nullable(),
		atp_number: z.string().trim().max(50).nullable(),
		atp_date_issued: z.string().regex(DATE_PATTERN, 'ATP date must be YYYY-MM-DD.').nullable()
	})
	.strict();

export type UpdateCompanySettingsInput = z.infer<typeof UpdateCompanySettingsSchema>;

/** Row of `api.company_settings_history` with the embedded changer profile. */
export const CompanySettingsHistorySchema = z.object({
	history_id: z.uuid(),
	settings_id: z.number().int(),
	company_name: z.string(),
	registered_address: z.string(),
	tin: z.string(),
	vat_status: z.string(),
	contact_info: z.string(),
	printer_name: z.string().nullable(),
	printer_tin: z.string().nullable(),
	atp_number: z.string().nullable(),
	atp_date_issued: z.string().nullable(),
	changed_by: z.uuid().nullable(),
	valid_from: z.string(),
	valid_to: z.string(),
	changed_at: z.string(),
	user_profiles: z
		.object({
			first_name: z.string().nullable(),
			middle_name: z.string().nullable(),
			last_name: z.string().nullable()
		})
		.nullable()
});

export type CompanySettingsHistoryRow = z.infer<typeof CompanySettingsHistorySchema>;

/** Human labels for the tracked fields (audit diffs, history timeline). */
export const SETTINGS_FIELD_LABELS: Record<keyof CompanySettingsFields, string> = {
	company_name: 'Company Name',
	registered_address: 'Registered Address',
	tin: 'TIN',
	vat_status: 'VAT Status',
	contact_info: 'Contact Info',
	printer_name: 'Printer Name',
	printer_tin: 'Printer TIN',
	atp_number: 'ATP Number',
	atp_date_issued: 'ATP Date Issued'
};
