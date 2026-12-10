import { describe, expect, it } from 'vitest';
import { formatTin, isValidTin, stripTin } from './tin';

describe('stripTin', () => {
	it('removes all non-digit characters', () => {
		expect(stripTin('123-456-789-000')).toBe('123456789000');
		expect(stripTin('abc 123 x45')).toBe('12345');
	});

	it('handles empty input', () => {
		expect(stripTin('')).toBe('');
	});
});

describe('formatTin', () => {
	it('groups digits 3-3-3-3 with hyphens', () => {
		expect(formatTin('123456789000')).toBe('123-456-789-000');
		expect(formatTin('123456789')).toBe('123-456-789');
	});

	it('formats partial input as typed', () => {
		expect(formatTin('1')).toBe('1');
		expect(formatTin('1234')).toBe('123-4');
		expect(formatTin('1234567')).toBe('123-456-7');
	});

	it('strips non-digits before formatting (paste-friendly)', () => {
		expect(formatTin('123.456.789.000')).toBe('123-456-789-000');
		expect(formatTin('TIN: 123456789000')).toBe('123-456-789-000');
	});

	it('caps at 12 digits', () => {
		expect(formatTin('123456789000999')).toBe('123-456-789-000');
	});

	it('handles empty input', () => {
		expect(formatTin('')).toBe('');
	});
});

describe('isValidTin', () => {
	it('accepts 9 digits (no branch code)', () => {
		expect(isValidTin('123-456-789')).toBe(true);
	});

	it('accepts 12 digits (with branch code)', () => {
		expect(isValidTin('123-456-789-000')).toBe(true);
	});

	it('rejects other lengths', () => {
		expect(isValidTin('123-45')).toBe(false);
		expect(isValidTin('123-456-78')).toBe(false);
		expect(isValidTin('123-456-7890')).toBe(false);
		expect(isValidTin('')).toBe(false);
	});

	it('validates unmasked input too', () => {
		expect(isValidTin('123456789000')).toBe(true);
		expect(isValidTin('12345678')).toBe(false);
	});
});
