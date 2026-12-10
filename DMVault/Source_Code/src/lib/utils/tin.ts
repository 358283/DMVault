/**
 * BIR TIN helpers. Philippine Tax Identification Numbers are 9 digits with an
 * optional 3-digit branch code, conventionally written 000-000-000 or
 * 000-000-000-000.
 */

/** Strips every non-digit character. */
export function stripTin(value: string): string {
	return value.replace(/\D/g, '');
}

/**
 * Auto-formats a TIN as the user types: digits grouped 3-3-3-3 with hyphens
 * (max 12 digits → 15 chars). Partial input is formatted with what exists,
 * so the mask stays stable while typing and deleting.
 */
export function formatTin(value: string): string {
	const digits = stripTin(value).slice(0, 12);
	const groups: string[] = [];
	for (let i = 0; i < digits.length; i += 3) {
		groups.push(digits.slice(i, i + 3));
	}
	return groups.join('-');
}

/** True when the TIN holds exactly 9 or 12 digits (branch code optional). */
export function isValidTin(value: string): boolean {
	const digits = stripTin(value);
	return digits.length === 9 || digits.length === 12;
}
