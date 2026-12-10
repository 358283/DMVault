import { z } from 'zod';

/** Mirrors `private.ip_application_status` (order = pipeline order). */
export const APPLICATION_STATUS = [
	'Client Intake',
	'Drafting',
	'Filing',
	'Examination',
	'Publication',
	'Grant',
	'Completed'
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUS)[number];

/** Columns the applications table can sort by (whitelist - never trust the URL). */
export const SORTABLE_COLUMNS = [
	'application_number',
	'title_of_invention',
	'client',
	'status',
	'created_at'
] as const;

export type ApplicationSortColumn = (typeof SORTABLE_COLUMNS)[number];

export type SortDirection = 'asc' | 'desc';

/** One entry in the multi-column sort stack; array order = sort priority. */
export interface ApplicationSort {
	column: ApplicationSortColumn;
	dir: SortDirection;
}

/** Applied when no `sort` param is present (or all values are invalid). */
export const DEFAULT_SORTS: ApplicationSort[] = [{ column: 'created_at', dir: 'desc' }];

/** Display labels for sortable columns (table headers + Sort menu). */
export const SORTABLE_COLUMN_LABELS: Record<ApplicationSortColumn, string> = {
	application_number: 'Application #',
	title_of_invention: 'Title of Invention',
	client: 'Client',
	status: 'Status',
	created_at: 'Date Created'
};

/**
 * Serializes the sort stack to the `column:dir,column:dir` URL format.
 * Returns null for the empty/default stack so the param stays out of the URL.
 */
export function serializeSorts(sorts: ApplicationSort[]): string | null {
	if (sorts.length === 0) return null;
	const serialized = sorts.map((s) => `${s.column}:${s.dir}`).join(',');
	const fallback = DEFAULT_SORTS.map((s) => `${s.column}:${s.dir}`).join(',');
	return serialized === fallback ? null : serialized;
}

/** Shared shape of the three application lookup tables (id + name). */
export const LookupEntrySchema = z.object({
	id: z.number().int(),
	name: z.string(),
	/** Optional display metadata (only present on type_of_invention). */
	description: z.string().optional(),
	tag: z.string().optional()
});

export type LookupEntry = z.infer<typeof LookupEntrySchema>;

const LookupRelationSchema = z
	.object({
		id: z.number().int(),
		name: z.string()
	})
	.nullable()
	.optional();

const EmbeddedClientSchema = z
	.object({
		first_name: z.string(),
		last_name: z.string(),
		email: z.string().nullable()
	})
	.nullable()
	.optional();

/** Row shape of `api.ip_applications` with embedded relations. */
export const IpApplicationSchema = z.object({
	application_id: z.uuid(),
	application_number: z.string().nullable(),
	client_id: z.uuid(),
	title_of_invention: z.string(),
	type_of_invention_id: z.number().int(),
	pre_protection_status_id: z.number().int().nullable(),
	type_of_office_action_id: z.number().int().nullable(),
	status: z.enum(APPLICATION_STATUS),
	filling_date: z.string().nullable(),
	ipophil_link: z.string().nullable(),
	fees: z.coerce.number().nullable(),
	deadline: z.string().nullable(),
	mailing_date: z.string().nullable(),
	publication_date: z.string().nullable(),
	inventor_names: z.array(z.string()),
	contact_details: z.array(z.string()),
	link_to_folder: z.string().nullable(),
	remarks: z.string().nullable(),
	team_assigned: z.string().nullable(),
	is_archived: z.boolean(),
	archived_at: z.string().nullable(),
	created_at: z.string(),
	updated_at: z.string(),
	/** Set by the set_last_modified_by trigger; null for pre-feature rows. */
	last_modified_by: z.uuid().nullable().optional(),
	// Embedded relations (present when fetched with joins)
	type_of_invention: LookupRelationSchema,
	pre_protection_status: LookupRelationSchema,
	type_of_office_action: LookupRelationSchema,
	client_profiles: EmbeddedClientSchema
});

export type IpApplication = z.infer<typeof IpApplicationSchema>;

// ─── Client detail page: filings card ────────────────────────────────────────

/**
 * Lean row shape for the client detail page "Application Filings" card.
 * Only the columns the card renders - avoids pulling full row payloads
 * (inventor names, contact details, remarks, …) for a summary list.
 */
export const ClientFilingSchema = z.object({
	application_id: z.uuid(),
	application_number: z.string().nullable(),
	title_of_invention: z.string(),
	status: z.enum(APPLICATION_STATUS),
	filling_date: z.string().nullable(),
	created_at: z.string(),
	type_of_invention: LookupRelationSchema
});

export type ClientFiling = z.infer<typeof ClientFilingSchema>;

// ─── Detail page: edit / update ──────────────────────────────────────────────

/** old → new diff per changed field, recorded in the audit log. */
export type ApplicationChanges = Record<string, { old: unknown; new: unknown }>;

/**
 * Form-facing edit snapshot for the detail page. Array columns are held as
 * comma-joined strings while editing; they are normalized back to arrays in
 * the submit payload (see `payloadToEditData` - both sides diff through the
 * same shape so the client preview matches the server-side audit diff).
 */
export interface ApplicationEditData {
	application_number: string;
	title_of_invention: string;
	type_of_invention_id: number | null;
	pre_protection_status_id: number | null;
	type_of_office_action_id: number | null;
	team_assigned: string | null;
	inventor_names: string;
	contact_details: string;
	filling_date: string | null;
	deadline: string | null;
	mailing_date: string | null;
	publication_date: string | null;
	ipophil_link: string;
	fees: number | null;
	remarks: string;
}

/** `date` columns travel as YYYY-MM-DD strings; null clears the value. */
const DateColumnSchema = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date')
	.nullable();

/**
 * Whitelisted payload for the saveApplication action. `.strict()` rejects any
 * key outside this list (mass-assignment guard) - the old project passed raw
 * client JSON straight into the UPDATE, which allowed arbitrary column writes.
 */
export const UpdateApplicationSchema = z
	.object({
		application_number: z.string().trim().max(100).nullable(),
		title_of_invention: z.string().trim().min(1, 'Title is required').max(500),
		type_of_invention_id: z.number().int().positive(),
		pre_protection_status_id: z.number().int().positive().nullable(),
		type_of_office_action_id: z.number().int().positive().nullable(),
		team_assigned: z.string().trim().min(1).max(100).nullable(),
		inventor_names: z.array(z.string().trim().min(1).max(200)).max(50),
		contact_details: z.array(z.string().trim().min(1).max(200)).max(50),
		filling_date: DateColumnSchema,
		deadline: DateColumnSchema,
		mailing_date: DateColumnSchema,
		publication_date: DateColumnSchema,
		ipophil_link: z
			.string()
			.trim()
			.max(2000)
			.nullable()
			.refine(
				(value) => value == null || value === '' || /^https?:\/\//i.test(value),
				'IPOPHL link must be an http(s) URL'
			),
		fees: z.number().nonnegative().max(9999999999.99).nullable(),
		remarks: z.string().trim().max(5000).nullable()
	})
	.strict();

export type UpdateApplicationPayload = z.infer<typeof UpdateApplicationSchema>;
