import { describe, expect, it } from 'vitest';
import { formatFullName, formatName } from './formatter';

describe('formatName', () => {
	it('formats a name with first, middle, and last names', () => {
		expect(formatName('John', 'Michael', 'Doe')).toBe('J. M. Doe');
	});

	it('omits a null middle name', () => {
		expect(formatName('John', null, 'Doe')).toBe('J. Doe');
	});

	it('supports a missing first name without adding extra whitespace', () => {
		expect(formatName('', 'Michael', 'Doe')).toBe('M. Doe');
	});

	it('returns the surname when both given names are empty', () => {
		expect(formatName('', null, 'Doe')).toBe('Doe');
	});
});

describe('formatFullName', () => {
	it('keeps every name part unabbreviated', () => {
		expect(formatFullName('Juan', 'Miguel', 'dela Cruz')).toBe('Juan Miguel dela Cruz');
	});

	it('omits null and blank parts without extra whitespace', () => {
		expect(formatFullName('Juan', null, 'dela Cruz')).toBe('Juan dela Cruz');
		expect(formatFullName('  ', '', 'dela Cruz')).toBe('dela Cruz');
	});

	it('returns an empty string when no parts are present', () => {
		expect(formatFullName(null, undefined, '')).toBe('');
	});
});
