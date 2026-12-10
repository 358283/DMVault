/**
 * Input guards for fields that must not contain digits, such as person and
 * inventor names. Sanitizers keep Unicode letters and common name punctuation
 * (spaces, periods for initials, hyphens, apostrophes) so pasted or typed
 * numbers are stripped before they reach the form state.
 */

const PERSON_NAME_DISALLOWED = /[^\p{L}\p{M}\s.'’\-]/gu;
const INVENTOR_LIST_DISALLOWED = /[^\p{L}\p{M}\s.,'’\-]/gu;

export function sanitizePersonName(value: string): string {
	return value.replace(PERSON_NAME_DISALLOWED, '');
}

/** Comma-separated inventor lists additionally keep commas. */
export function sanitizeInventorList(value: string): string {
	return value.replace(INVENTOR_LIST_DISALLOWED, '');
}

function cleanField(input: HTMLInputElement, sanitize: (value: string) => string): string {
	const sanitized = sanitize(input.value);
	if (input.value === sanitized) return sanitized;

	const caret = input.selectionStart;
	input.value = sanitized;
	if (caret !== null) {
		const nextCaret = Math.min(caret, sanitized.length);
		input.setSelectionRange(nextCaret, nextCaret);
	}
	return sanitized;
}

/** Event handler helper for person-name inputs. */
export function guardPersonNameInput(event: Event): string {
	return cleanField(event.currentTarget as HTMLInputElement, sanitizePersonName);
}

/** Event handler helper for comma-separated inventor-list inputs. */
export function guardInventorListInput(event: Event): string {
	return cleanField(event.currentTarget as HTMLInputElement, sanitizeInventorList);
}
