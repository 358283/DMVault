import { describe, expect, it } from 'vitest';
import { normalizeWorksheetRows, parseSpreadsheet } from './spreadsheet-parser';

describe('normalizeWorksheetRows', () => {
	it('normalizes ragged rows, coerces cell types, and strips inherited properties', () => {
		const sparse: unknown[] = [];
		sparse[0] = 'A';
		sparse[2] = 42;

		const result = normalizeWorksheetRows([['Name', 'Active'], sparse, [true, null, undefined]]);

		expect(result.totalRows).toBe(3);
		expect(result.totalCols).toBe(3);
		expect(result.truncatedRows).toBe(false);
		expect(result.truncatedCols).toBe(false);
		expect(result.rows).toEqual([
			['Name', 'Active', ''],
			['A', '', '42'],
			['true', '', '']
		]);
	});

	it('caps rows and columns and reports truncation flags', () => {
		const raw = [
			['1', '2', '3', '4'],
			['5', '6', '7', '8'],
			['9', '10', '11', '12']
		];
		const capped = normalizeWorksheetRows(raw, 2, 3);
		expect(capped.truncatedRows).toBe(true);
		expect(capped.truncatedCols).toBe(true);
		expect(capped.totalRows).toBe(3);
		expect(capped.totalCols).toBe(4);
		expect(capped.rows).toEqual([
			['1', '2', '3'],
			['5', '6', '7']
		]);
	});
});

describe('parseSpreadsheet', () => {
	it('parses CSV blobs into structured worksheet rows', async () => {
		const csvBlob = new Blob(['Title,Status,Amount\n"Widget, Pro",Filed,1500\n'], {
			type: 'text/csv'
		});
		const workbook = await parseSpreadsheet(csvBlob, 'filings.csv');
		expect(workbook.sheets.length).toBeGreaterThanOrEqual(1);
		expect(workbook.sheets[0].rows[0]).toEqual(['Title', 'Status', 'Amount']);
		expect(workbook.sheets[0].rows[1]).toEqual(['Widget, Pro', 'Filed', '1500']);
	});
});
