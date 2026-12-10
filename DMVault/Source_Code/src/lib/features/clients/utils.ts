import type { ClientChanges, ClientEditData, ClientProfile, UpdateClientPayload } from './types';
import phoneFormats from '$lib/constants/phone_format.json';

interface PhoneFormatEntry {
	dial_code: string;
}

/**
 * Parse an existing mobile_number string like "+63 912 345 6789" into
 * { dialCode, localNumber } by matching known dial codes.
 */
export function parsePhone(raw: string | null | undefined): {
	dialCode: string;
	localNumber: string;
} {
	if (!raw) return { dialCode: '+63', localNumber: '' };
	const trimmed = raw.trim();
	const sorted = [...(phoneFormats as PhoneFormatEntry[])].sort(
		(a, b) => b.dial_code.length - a.dial_code.length
	);
	for (const fmt of sorted) {
		if (trimmed.startsWith(fmt.dial_code)) {
			return {
				dialCode: fmt.dial_code,
				localNumber: trimmed.slice(fmt.dial_code.length).trim()
			};
		}
	}
	return { dialCode: '+63', localNumber: trimmed };
}

/** Build a fresh editData snapshot from the current client profile. */
export function buildClientEditData(client: ClientProfile): ClientEditData {
	return {
		is_individual: client.is_individual,
		first_name: client.first_name ?? '',
		last_name: client.last_name ?? '',
		middle_name: client.middle_name ?? '',
		email: client.email ?? '',
		mobile_number: client.mobile_number ?? '',
		nationality: client.nationality ?? '',
		company_name: client.company_name ?? '',
		company_address: client.company_address ?? '',
		tin: client.tin ?? '',
		business_style: client.business_style ?? '',
		registered_address: client.registered_address ?? ''
	};
}

/** Convert validated backend payload back into edit form shape for comparison. */
export function payloadToEditData(payload: UpdateClientPayload): ClientEditData {
	return {
		is_individual: payload.is_individual,
		first_name: payload.first_name ?? '',
		last_name: payload.last_name ?? '',
		middle_name: payload.middle_name ?? '',
		email: payload.email ?? '',
		mobile_number: payload.mobile_number ?? '',
		nationality: payload.nationality ?? '',
		company_name: payload.company_name ?? '',
		company_address: payload.company_address ?? '',
		tin: payload.tin ?? '',
		business_style: payload.business_style ?? '',
		registered_address: payload.registered_address ?? ''
	};
}

const FIELD_LABELS: Record<keyof ClientEditData, string> = {
	is_individual: 'Entity Category',
	first_name: 'First Name',
	last_name: 'Last Name',
	middle_name: 'Middle Name',
	email: 'Primary Email Address',
	mobile_number: 'Mobile Number',
	nationality: 'Nationality',
	company_name: 'Organization Name',
	company_address: 'Principal Business Address',
	tin: 'Tax Identification Number (TIN)',
	business_style: 'Registered Business Style',
	registered_address: 'BIR Registered Tax Address'
};

/** Compute audit diff dictionary between original form values and updated form values. */
export function computeClientChanges(
	original: ClientEditData,
	current: ClientEditData
): ClientChanges | null {
	const changes: ClientChanges = {};
	const keys = Object.keys(original) as Array<keyof ClientEditData>;

	for (const key of keys) {
		const origVal = original[key];
		const currVal = current[key];

		if (origVal !== currVal) {
			const label = FIELD_LABELS[key] || key;
			let displayOld: unknown = origVal;
			let displayNew: unknown = currVal;

			if (key === 'is_individual') {
				displayOld = origVal ? 'Individual' : 'Company / Organization';
				displayNew = currVal ? 'Individual' : 'Company / Organization';
			}

			changes[label] = {
				old: displayOld === '' ? null : displayOld,
				new: displayNew === '' ? null : displayNew
			};
		}
	}

	return Object.keys(changes).length > 0 ? changes : null;
}

/** Format ISO timestamp string into human-friendly date (e.g. "Jan 15, 2026"). */
export function formatDateLabel(dateStr: string | null | undefined): string {
	if (!dateStr) return 'N/A';
	try {
		const date = new Date(dateStr);
		if (isNaN(date.getTime())) return 'N/A';
		return date.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	} catch {
		return 'N/A';
	}
}
