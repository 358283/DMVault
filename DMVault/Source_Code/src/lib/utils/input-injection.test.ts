import { describe, expect, it } from 'vitest';
import { containsMarkup, firstMarkupField, markupKind } from './input-injection';

describe('markupKind', () => {
	it('detects script tags', () => {
		expect(markupKind('<script>alert(1)</script>')).toBe('html-tag');
	});

	it('detects img tags with inline event handlers', () => {
		expect(markupKind('<img src=x onerror=alert(1)>')).toBe('event-handler');
	});

	it('detects javascript: URIs', () => {
		expect(markupKind('<a href="javascript:alert(1)">x</a>')).toBe('javascript-uri');
	});

	it('detects html comments', () => {
		expect(markupKind('hello <!-- xss -->')).toBe('html-comment');
	});

	it('returns null for clean text', () => {
		expect(markupKind('Portable Water Filtration Device')).toBeNull();
	});

	it('does not flag comparison operators or plain math', () => {
		expect(markupKind('a < b and c > d')).toBeNull();
		expect(markupKind('1 < 2')).toBeNull();
	});
});

describe('containsMarkup', () => {
	it('flags markup and passes clean strings', () => {
		expect(containsMarkup('<div>')).toBe(true);
		expect(containsMarkup('normal text')).toBe(false);
		expect(containsMarkup('')).toBe(false);
	});
});

describe('firstMarkupField', () => {
	it('returns the first tainted field with a truncated snippet', () => {
		const entries: [string, string][] = [
			['first_name', 'Jane'],
			['last_name', 'Doe'],
			['title', 'A <script>alert(1)</script> device']
		];
		expect(firstMarkupField(entries)).toEqual({
			field: 'title',
			kind: 'html-tag',
			snippet: 'A <script>alert(1)</script> device'
		});
	});

	it('returns null when everything is clean', () => {
		const entries: [string, string][] = [
			['first_name', 'Jane'],
			['last_name', 'Doe']
		];
		expect(firstMarkupField(entries)).toBeNull();
	});
});
