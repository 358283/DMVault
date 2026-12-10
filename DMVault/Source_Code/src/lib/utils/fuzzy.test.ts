import { describe, expect, it } from 'vitest';
import { fuzzyFilter, fuzzyScore } from './fuzzy';

describe('fuzzyScore', () => {
	it('treats an empty or whitespace query as a trivial match', () => {
		expect(fuzzyScore('', 'anything')).toBe(0);
		expect(fuzzyScore('   ', 'anything')).toBe(0);
	});

	it('scores prefix matches highest', () => {
		expect(fuzzyScore('dmv', 'DMV IP Consultancy')).toBeGreaterThan(
			fuzzyScore('dmv', 'The DMV Group')
		);
	});

	it('matches at a word boundary', () => {
		expect(fuzzyScore('ip', 'DMV IP Consultancy')).toBeGreaterThan(0);
	});

	it('matches interior substrings', () => {
		expect(fuzzyScore('onsul', 'DMV IP Consultancy')).toBeGreaterThan(0);
	});

	it('matches subsequences (initials)', () => {
		expect(fuzzyScore('dic', 'DMV IP Consultancy')).toBeGreaterThan(0);
	});

	it('returns -1 when there is no match', () => {
		expect(fuzzyScore('xyz', 'DMV IP Consultancy')).toBe(-1);
	});

	it('requires every query token to match', () => {
		expect(fuzzyScore('dmv patent', 'DMV IP Consultancy')).toBe(-1);
		expect(fuzzyScore('dmv consultancy', 'DMV IP Consultancy')).toBeGreaterThan(0);
	});

	it('is case-insensitive', () => {
		expect(fuzzyScore('JUAN', 'juan dela cruz')).toBeGreaterThan(0);
	});
});

describe('fuzzyFilter', () => {
	const clients: { name: string; tin: string | null }[] = [
		{ name: 'Juan Dela Cruz', tin: '123-456-789' },
		{ name: 'DMV IP Consultancy', tin: '009-000-001' },
		{ name: 'Maria Santos', tin: '456-123-000' }
	];
	const fields = (c: { name: string; tin: string | null }) => [c.name, c.tin];

	it('returns all items for an empty query', () => {
		expect(fuzzyFilter(clients, '', fields)).toHaveLength(3);
	});

	it('matches against any of the fields', () => {
		const result = fuzzyFilter(clients, '456-123', fields);
		expect(result.map((c) => c.name)).toEqual(['Maria Santos']);
	});

	it('ranks better matches first', () => {
		const result = fuzzyFilter(clients, 'dmv', fields);
		expect(result[0].name).toBe('DMV IP Consultancy');
	});

	it('returns an empty array when nothing matches', () => {
		expect(fuzzyFilter(clients, 'zzz', fields)).toEqual([]);
	});

	it('skips null fields without failing', () => {
		const rows = [{ name: 'Acme Corp', tin: null }];
		expect(fuzzyFilter(rows, 'acme', fields)).toHaveLength(1);
	});
});
