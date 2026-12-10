import { z } from 'zod';

export const CLIENT_TYPES = ['all', 'company', 'individual'] as const;
export type ClientTypeFilter = (typeof CLIENT_TYPES)[number];

export const SORTABLE_COLUMNS = ['name', 'type', 'email', 'created_at'] as const;
export type ClientSortColumn = (typeof SORTABLE_COLUMNS)[number];

export type SortDirection = 'asc' | 'desc';

export interface ClientSort {
	column: ClientSortColumn;
	dir: SortDirection;
}

export const DEFAULT_SORTS: ClientSort[] = [{ column: 'created_at', dir: 'desc' }];

export const SORTABLE_COLUMN_LABELS: Record<ClientSortColumn, string> = {
	name: 'Client Name',
	type: 'Type',
	email: 'Email',
	created_at: 'Recorded Date'
};

export function serializeSorts(sorts: ClientSort[]): string | null {
	if (sorts.length === 0) return null;
	const serialized = sorts.map((s) => `${s.column}:${s.dir}`).join(',');
	const fallback = DEFAULT_SORTS.map((s) => `${s.column}:${s.dir}`).join(',');
	return serialized === fallback ? null : serialized;
}

export const ClientProfileSchema = z.object({
	client_id: z.uuid(),
	is_individual: z.boolean(),
	first_name: z.string(),
	last_name: z.string(),
	middle_name: z.string().nullable(),
	email: z.string().nullable(),
	mobile_number: z.string().nullable(),
	nationality: z.string().nullable(),
	company_name: z.string().nullable(),
	company_address: z.string().nullable(),
	tin: z.string().nullable(),
	business_style: z.string().nullable(),
	registered_address: z.string().nullable(),
	is_archived: z.boolean(),
	archived_at: z.string().nullable(),
	created_at: z.string(),
	updated_at: z.string()
});

export type ClientProfile = z.infer<typeof ClientProfileSchema>;

export function getClientDisplayName(
	client: Pick<
		ClientProfile,
		'is_individual' | 'first_name' | 'middle_name' | 'last_name' | 'company_name'
	>
): string {
	if (!client.is_individual && client.company_name?.trim()) {
		return client.company_name.trim();
	}
	const parts = [client.first_name, client.middle_name, client.last_name].filter((p): p is string =>
		Boolean(p && p.trim())
	);
	return parts.join(' ') || 'Unnamed Client';
}

/**
 * Shared base for nullable free-text client fields: trim, coerce '' → null,
 * then enforce the given max length. Individual fields layer format checks
 * (email / phone / TIN) on top via `.refine()`.
 */
function nullableText(max: number) {
	return z
		.string()
		.trim()
		.max(max)
		.nullable()
		.transform((val) => (val === '' ? null : val));
}

export const UpdateClientSchema = z
	.object({
		is_individual: z.boolean(),
		first_name: nullableText(100),
		last_name: nullableText(100),
		middle_name: nullableText(100),
		email: nullableText(254).refine(
			(val) => val === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
			'Enter a valid email address'
		),
		mobile_number: nullableText(40).refine(
			(val) => val === null || /^\+?[0-9][0-9 ()-]*$/.test(val),
			'Enter a valid phone number'
		),
		nationality: nullableText(100),
		company_name: nullableText(200),
		company_address: nullableText(500),
		tin: nullableText(30).refine(
			(val) => val === null || /^[0-9 -]*$/.test(val),
			'Enter a valid TIN'
		),
		business_style: nullableText(200),
		registered_address: nullableText(500)
	})
	.strict()
	.superRefine((data, ctx) => {
		if (data.is_individual) {
			if (!data.first_name) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					message: 'First name is required for individual clients.',
					path: ['first_name']
				});
			}
			if (!data.last_name) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					message: 'Last name is required for individual clients.',
					path: ['last_name']
				});
			}
		} else {
			if (!data.company_name) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					message: 'Organization name is required for companies.',
					path: ['company_name']
				});
			}
		}
	});

export type UpdateClientPayload = z.infer<typeof UpdateClientSchema>;

export interface ClientEditData {
	is_individual: boolean;
	first_name: string;
	last_name: string;
	middle_name: string;
	email: string;
	mobile_number: string;
	nationality: string;
	company_name: string;
	company_address: string;
	tin: string;
	business_style: string;
	registered_address: string;
}

export type ClientChanges = Record<string, { old: unknown; new: unknown }>;
