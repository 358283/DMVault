import type {
	ApplicationChanges,
	ApplicationEditData,
	IpApplication,
	LookupEntry,
	UpdateApplicationPayload
} from './types';

/** Display name of the application's client ("First Last"), or 'N/A'. */
export function getClientName(app: IpApplication): string {
	const parts = [app.client_profiles?.first_name, app.client_profiles?.last_name].filter(Boolean);
	return parts.length > 0 ? parts.join(' ') : 'N/A';
}

// ─── Detail page: edit / update ──────────────────────────────────────────────

/** Lookup lists needed to resolve FK ids to human-readable names in diffs. */
export interface ApplicationLookups {
	inventionTypes: LookupEntry[];
	protectionStatuses: LookupEntry[];
	officeActions: LookupEntry[];
}

/** Splits a comma-joined form string into a trimmed, non-empty string array. */
export function splitJoined(value: string): string[] {
	return value
		.split(',')
		.map((entry) => entry.trim())
		.filter(Boolean);
}

/** Fresh edit-form snapshot from an application row (arrays → comma-joined). */
export function buildEditData(app: IpApplication): ApplicationEditData {
	return {
		application_number: app.application_number ?? '',
		title_of_invention: app.title_of_invention,
		type_of_invention_id: app.type_of_invention_id,
		pre_protection_status_id: app.pre_protection_status_id,
		type_of_office_action_id: app.type_of_office_action_id,
		team_assigned: app.team_assigned,
		inventor_names: app.inventor_names.join(', '),
		contact_details: app.contact_details.join(', '),
		filling_date: app.filling_date,
		deadline: app.deadline,
		mailing_date: app.mailing_date,
		publication_date: app.publication_date,
		ipophil_link: app.ipophil_link ?? '',
		fees: app.fees,
		remarks: app.remarks ?? ''
	};
}

/**
 * Normalizes a validated update payload back into the edit-data shape so the
 * client-side preview diff and the server-side audit diff compare identical
 * representations (e.g. "A,B" and "A, B" normalize to the same array → no diff).
 */
export function payloadToEditData(payload: UpdateApplicationPayload): ApplicationEditData {
	return {
		application_number: payload.application_number ?? '',
		title_of_invention: payload.title_of_invention,
		type_of_invention_id: payload.type_of_invention_id,
		pre_protection_status_id: payload.pre_protection_status_id,
		type_of_office_action_id: payload.type_of_office_action_id,
		team_assigned: payload.team_assigned,
		inventor_names: payload.inventor_names.join(', '),
		contact_details: payload.contact_details.join(', '),
		filling_date: payload.filling_date,
		deadline: payload.deadline,
		mailing_date: payload.mailing_date,
		publication_date: payload.publication_date,
		ipophil_link: payload.ipophil_link ?? '',
		fees: payload.fees,
		remarks: payload.remarks ?? ''
	};
}

function resolveLookupName(entries: LookupEntry[], id: number | null): string | null {
	if (id == null) return null;
	return entries.find((entry) => entry.id === id)?.name ?? null;
}

/**
 * Computes the old → new diff between two edit-data snapshots. Lookup FK ids
 * are resolved to names so the audit trail stays human-readable. Returns null
 * when nothing changed.
 */
export function computeApplicationChanges(
	original: ApplicationEditData,
	edited: ApplicationEditData,
	lookups: ApplicationLookups
): ApplicationChanges | null {
	const changes: ApplicationChanges = {};

	const simpleFields = [
		'application_number',
		'title_of_invention',
		'inventor_names',
		'contact_details',
		'filling_date',
		'deadline',
		'mailing_date',
		'publication_date',
		'ipophil_link',
		'fees',
		'remarks'
	] as const;

	for (const field of simpleFields) {
		const oldValue = original[field];
		const newValue = edited[field];
		if (String(oldValue ?? '') !== String(newValue ?? '')) {
			changes[field] = { old: oldValue || null, new: newValue || null };
		}
	}

	if (original.type_of_invention_id !== edited.type_of_invention_id) {
		changes['type_of_invention'] = {
			old: resolveLookupName(lookups.inventionTypes, original.type_of_invention_id),
			new: resolveLookupName(lookups.inventionTypes, edited.type_of_invention_id)
		};
	}

	if (original.pre_protection_status_id !== edited.pre_protection_status_id) {
		changes['pre_protection_status'] = {
			old: resolveLookupName(lookups.protectionStatuses, original.pre_protection_status_id),
			new: resolveLookupName(lookups.protectionStatuses, edited.pre_protection_status_id)
		};
	}

	if (original.type_of_office_action_id !== edited.type_of_office_action_id) {
		changes['type_of_office_action'] = {
			old: resolveLookupName(lookups.officeActions, original.type_of_office_action_id),
			new: resolveLookupName(lookups.officeActions, edited.type_of_office_action_id)
		};
	}

	if (original.team_assigned !== edited.team_assigned) {
		changes['team_assigned'] = {
			old: original.team_assigned,
			new: edited.team_assigned
		};
	}

	return Object.keys(changes).length > 0 ? changes : null;
}
