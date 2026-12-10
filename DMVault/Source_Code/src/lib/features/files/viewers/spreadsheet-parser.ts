export const MAX_SHEET_ROWS = 2_000;
export const MAX_SHEET_COLS = 100;

export interface ParsedSheet {
	name: string;
	rows: string[][];
	totalRows: number;
	totalCols: number;
	truncatedRows: boolean;
	truncatedCols: boolean;
}

export interface ParsedWorkbook {
	sheets: ParsedSheet[];
}

function stringifyCell(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (value instanceof Date) return value.toISOString();
	return String(value);
}

/**
 * Normalizes raw 2D worksheet data into fixed-width string rows with hard
 * row/column caps and prototype-pollution-safe own-property access.
 */
export function normalizeWorksheetRows(
	rawRows: unknown,
	maxRows = MAX_SHEET_ROWS,
	maxCols = MAX_SHEET_COLS
): Omit<ParsedSheet, 'name'> {
	const sourceRows = Array.isArray(rawRows) ? rawRows : [];
	const totalRows = sourceRows.length;
	const truncatedRows = totalRows > maxRows;
	const rowLimit = Math.min(totalRows, maxRows);

	let totalCols = 0;
	for (let r = 0; r < totalRows; r++) {
		const row = sourceRows[r];
		if (Array.isArray(row) && row.length > totalCols) {
			totalCols = row.length;
		}
	}

	const truncatedCols = totalCols > maxCols;
	const colLimit = Math.min(totalCols, maxCols);
	const rows: string[][] = [];

	for (let r = 0; r < rowLimit; r++) {
		const rawRow = sourceRows[r];
		const normalized: string[] = new Array<string>(colLimit);
		for (let c = 0; c < colLimit; c++) {
			const cell =
				Array.isArray(rawRow) && Object.prototype.hasOwnProperty.call(rawRow, c) ? rawRow[c] : '';
			normalized[c] = stringifyCell(cell);
		}
		rows.push(normalized);
	}

	return {
		rows,
		totalRows,
		totalCols,
		truncatedRows,
		truncatedCols
	};
}

export async function parseSpreadsheet(blob: Blob, fileName: string): Promise<ParsedWorkbook> {
	const { default: tabularjs } = await import('tabularjs');
	const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
	const parsed = await tabularjs(file);
	const worksheets = Array.isArray(parsed?.worksheets) ? parsed.worksheets : [];

	const sheets: ParsedSheet[] = worksheets.map((ws, index) => {
		const rawName =
			ws &&
			typeof ws === 'object' &&
			Object.prototype.hasOwnProperty.call(ws, 'worksheetName') &&
			typeof ws.worksheetName === 'string' &&
			ws.worksheetName.trim()
				? ws.worksheetName.trim()
				: `Sheet ${index + 1}`;
		const rawData =
			ws && typeof ws === 'object' && Object.prototype.hasOwnProperty.call(ws, 'data')
				? ws.data
				: [];
		return {
			name: rawName,
			...normalizeWorksheetRows(rawData)
		};
	});

	return { sheets };
}
