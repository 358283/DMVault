import { describe, expect, it } from 'vitest';
import { CsvReportBuilder, escapeCell, money, sharePct } from './builder';

describe('escapeCell', () => {
	it('leaves plain values unchanged', () => {
		expect(escapeCell('Hello')).toBe('Hello');
		expect(escapeCell(42)).toBe('42');
	});

	it('quotes values containing commas', () => {
		expect(escapeCell('a,b')).toBe('"a,b"');
	});

	it('doubles internal double quotes', () => {
		expect(escapeCell('say "hi"')).toBe('"say ""hi"""');
	});

	it('quotes values containing newlines', () => {
		expect(escapeCell('a\nb')).toBe('"a\nb"');
	});

	it('renders null/undefined as empty', () => {
		expect(escapeCell(null)).toBe('');
		expect(escapeCell(undefined)).toBe('');
	});
});

describe('CsvReportBuilder', () => {
	it('serializes sections and rows with CRLF line endings', () => {
		const csv = new CsvReportBuilder();
		csv.addRow(['Report', 'Monthly Filing Report']);
		csv.addSection('Summary');
		csv.addRow(['Total Filings', 4]);
		expect(csv.serialize()).toBe('Report,Monthly Filing Report\r\nSummary\r\nTotal Filings,4');
	});

	it('emits blank separator rows as empty lines', () => {
		const csv = new CsvReportBuilder();
		csv.addRow(['A', 1]);
		csv.addBlank();
		csv.addRow(['B', 2]);
		expect(csv.serialize()).toBe('A,1\r\n\r\nB,2');
	});
});

describe('money', () => {
	it('formats to two decimals', () => {
		expect(money(11200)).toBe('11200.00');
		expect(money(11200.5)).toBe('11200.50');
	});
});

describe('sharePct', () => {
	it('computes a one-decimal percentage', () => {
		expect(sharePct(3, 4)).toBe('75.0');
	});

	it('returns 0.0 when total is zero', () => {
		expect(sharePct(3, 0)).toBe('0.0');
	});
});
