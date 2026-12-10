// ── CSV report builder ────────────────────────────────────────────
// A lightweight, dependency-free counterpart to the PDF builder. CSV output
// focuses on numbers/statistics (no narrative prose), mirroring the PDF tables.

export interface CsvMeta {
	periodLabel: string;
	generatedAt: string;
	filename: string;
}

export type CsvCell = string | number | null | undefined;

/** RFC 4180 cell quoting: quote values containing commas, quotes, or newlines. */
export function escapeCell(value: CsvCell): string {
	const s = value == null ? '' : String(value);
	if (/[",\r\n]/.test(s)) {
		return `"${s.replace(/"/g, '""')}"`;
	}
	return s;
}

/** Fluent, data-driven builder for CSV report exports. */
export class CsvReportBuilder {
	private rows: CsvCell[][] = [];

	/** A section heading rendered as its own single-cell row. */
	addSection(title: string): this {
		this.rows.push([title]);
		return this;
	}

	/** A normal data row. */
	addRow(cells: CsvCell[]): this {
		this.rows.push(cells);
		return this;
	}

	/** A blank separator row between sections. */
	addBlank(): this {
		this.rows.push([]);
		return this;
	}

	/** Serializes accumulated rows to an RFC 4180 CSV string (CRLF line endings). */
	serialize(): string {
		return this.rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
	}

	/** Builds the Blob (with a UTF-8 BOM for Excel) and triggers a download. */
	download(filename: string): void {
		const csv = `\ufeff${this.serialize()}`;
		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = `${filename}.csv`;
		anchor.click();
		setTimeout(() => URL.revokeObjectURL(url), 10_000);
	}
}

/** Two-decimal numeric money string (no symbol, so spreadsheets can sum it). */
export function money(value: number): string {
	return value.toFixed(2);
}

/** Percentage share as a one-decimal numeric string, e.g. "12.5". */
export function sharePct(part: number, total: number): string {
	return total > 0 ? ((part / total) * 100).toFixed(1) : '0.0';
}
