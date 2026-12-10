import { formatName } from '$lib/utils/formatter';
import {
	SETTINGS_FIELD_LABELS,
	type CompanySettings,
	type CompanySettingsFields,
	type CompanySettingsHistoryRow,
	type SettingsFormValues
} from './types';

// ─── ATP validity ────────────────────────────────────────────────────────────

/** BIR Authority-to-Print validity window: 5 years from the date issued. */
export const ATP_VALIDITY_YEARS = 5;
/** The badge warns this many days before the ATP lapses. */
export const ATP_WARNING_DAYS = 180;

export type AtpValidityStatus = 'valid' | 'expiring' | 'expired';

export interface AtpValidity {
	status: AtpValidityStatus;
	/** YYYY-MM-DD expiry date (issue date + 5 years). */
	expiryDate: string;
	/** Whole days until expiry (negative when already expired). */
	daysRemaining: number;
}

function toYmd(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/**
 * Computes the BIR ATP validity window (5 years from issue). Returns null
 * when no usable issue date exists, callers hide the badge in that case.
 */
export function getAtpValidity(atpDateIssued: string | null, now = new Date()): AtpValidity | null {
	if (!atpDateIssued) return null;
	const issued = new Date(`${atpDateIssued}T00:00:00`);
	if (Number.isNaN(issued.getTime())) return null;

	const expiry = new Date(issued);
	expiry.setFullYear(expiry.getFullYear() + ATP_VALIDITY_YEARS);

	const daysRemaining = Math.ceil((expiry.getTime() - now.getTime()) / 86_400_000);
	const status: AtpValidityStatus =
		daysRemaining < 0 ? 'expired' : daysRemaining <= ATP_WARNING_DAYS ? 'expiring' : 'valid';

	return { status, expiryDate: toYmd(expiry), daysRemaining };
}

// ─── Field extraction & diffs ────────────────────────────────────────────────

/** Plucks the nine tracked fields out of a settings-shaped row. */
export function extractSettingsFields(
	row: CompanySettings | CompanySettingsHistoryRow
): CompanySettingsFields {
	return {
		company_name: row.company_name,
		registered_address: row.registered_address,
		tin: row.tin,
		vat_status: row.vat_status,
		contact_info: row.contact_info,
		printer_name: row.printer_name,
		printer_tin: row.printer_tin,
		atp_number: row.atp_number,
		atp_date_issued: row.atp_date_issued
	};
}

/** Converts tracked fields to editable form values (null → ''). */
export function fieldsToFormValues(fields: CompanySettingsFields): SettingsFormValues {
	return {
		company_name: fields.company_name,
		registered_address: fields.registered_address,
		tin: fields.tin,
		vat_status: fields.vat_status,
		contact_info: fields.contact_info,
		printer_name: fields.printer_name ?? '',
		printer_tin: fields.printer_tin ?? '',
		atp_number: fields.atp_number ?? '',
		atp_date_issued: fields.atp_date_issued ?? ''
	};
}

/** True when the form values differ from the saved tracked fields. */
export function isSettingsDirty(saved: CompanySettingsFields, form: SettingsFormValues): boolean {
	return (
		diffSettingsFields(saved, {
			...form,
			printer_name: form.printer_name || null,
			printer_tin: form.printer_tin || null,
			atp_number: form.atp_number || null,
			atp_date_issued: form.atp_date_issued || null
		}).length > 0
	);
}

export interface SettingsFieldChange {
	field: keyof CompanySettingsFields;
	label: string;
	oldValue: string | null;
	newValue: string | null;
}

/**
 * Labeled, human-readable diff between two settings snapshots. Empty-string
 * and null are treated as the same "unset" value so optional fields don't
 * produce phantom changes.
 */
export function diffSettingsFields(
	before: CompanySettingsFields,
	after: CompanySettingsFields
): SettingsFieldChange[] {
	const changes: SettingsFieldChange[] = [];
	for (const field of Object.keys(SETTINGS_FIELD_LABELS) as (keyof CompanySettingsFields)[]) {
		const oldValue = before[field] || null;
		const newValue = after[field] || null;
		if (oldValue !== newValue) {
			changes.push({ field, label: SETTINGS_FIELD_LABELS[field], oldValue, newValue });
		}
	}
	return changes;
}

/** Audit-log `changes` shape: Record<field, { old, new }> (server-computed). */
export function computeSettingsChanges(
	before: CompanySettingsFields,
	after: CompanySettingsFields
): Record<string, { old: string | null; new: string | null }> {
	const changes: Record<string, { old: string | null; new: string | null }> = {};
	for (const change of diffSettingsFields(before, after)) {
		changes[change.field] = { old: change.oldValue, new: change.newValue };
	}
	return changes;
}

// ─── History timeline ────────────────────────────────────────────────────────

export interface SettingsRevision {
	historyId: string;
	/** When the update that ENDED this revision happened. */
	changedAt: string;
	/** Staff member who performed that update (display name). */
	changedByName: string;
	/** The values that were replaced (the trigger's OLD snapshot). */
	previous: CompanySettingsFields;
	/** Field-level diff between the replaced values and their successor. */
	changes: SettingsFieldChange[];
	/** Effective window of the replaced values. */
	validFrom: string;
	validTo: string;
}

export interface SettingsTimeline {
	/** Live values from company_settings, effective since updated_at. */
	current: CompanySettingsFields;
	currentSince: string;
	/** Who set the current values (changer of the newest history row). */
	currentSetByName: string | null;
	/** Change events, newest first. */
	revisions: SettingsRevision[];
}

function changerName(row: CompanySettingsHistoryRow): string {
	if (!row.user_profiles) return 'Unknown user';
	const name = formatName(
		row.user_profiles.first_name ?? '',
		row.user_profiles.middle_name,
		row.user_profiles.last_name ?? ''
	);
	return name || 'Unknown user';
}

/**
 * Builds the Audit & Change History model. History rows are snapshots of
 * replaced values; each row's successor is the next-newer snapshot (or the
 * live row for the most recent change), which yields the old → new diff.
 *
 * @param history rows ordered newest first (changed_at DESC)
 */
export function buildSettingsTimeline(
	current: CompanySettings,
	history: CompanySettingsHistoryRow[]
): SettingsTimeline {
	const revisions: SettingsRevision[] = history.map((row, index) => {
		const previous = extractSettingsFields(row);
		const successor =
			index === 0 ? extractSettingsFields(current) : extractSettingsFields(history[index - 1]);
		return {
			historyId: row.history_id,
			changedAt: row.changed_at,
			changedByName: changerName(row),
			previous,
			changes: diffSettingsFields(previous, successor),
			validFrom: row.valid_from,
			validTo: row.valid_to
		};
	});

	return {
		current: extractSettingsFields(current),
		currentSince: current.updated_at,
		currentSetByName: history.length > 0 ? changerName(history[0]) : null,
		revisions
	};
}
