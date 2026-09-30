/**
 * Minimal RFC 4180 CSV writer + parser (no dependency).
 *
 * Writer:
 *   - Fields containing `"`, `,`, CR or LF are quoted; quotes are doubled.
 *   - Records end with CRLF (RFC 4180 §2.1).
 *   - Spreadsheet formula injection is neutralised by default: a text cell
 *     starting with `=`, `+`, `-`, `@`, TAB or CR gets a leading `'` (OWASP
 *     "CSV injection"). Finite numbers are written as-is, so negative numbers
 *     stay numeric.
 *   - `CSV_BOM` can be prepended so Excel opens UTF-8 (Urdu names, `₨`) correctly.
 *
 * Parser:
 *   - Quoted fields with embedded commas, quotes (`""`) and line breaks.
 *   - CRLF, LF or CR record separators; a leading UTF-8 BOM is stripped.
 *   - Returns rows of strings; `parseCsvRecords` maps them onto the header row.
 */

export const CSV_BOM = "﻿";
const CRLF = "\r\n";
const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

export type CsvCell = string | number | boolean | null | undefined | Date;

export interface CsvWriteOptions {
	/** Prefix formula-looking text with `'` (default true). */
	escapeFormulas?: boolean;
}

/** Serialise one cell. */
export function formatCsvCell(value: CsvCell, options: CsvWriteOptions = {}): string {
	if (value === null || value === undefined) {
		return "";
	}
	if (typeof value === "number") {
		return Number.isFinite(value) ? String(value) : "";
	}
	if (typeof value === "boolean") {
		return value ? "true" : "false";
	}
	let text = value instanceof Date ? (Number.isNaN(value.getTime()) ? "" : value.toISOString()) : String(value);
	if ((options.escapeFormulas ?? true) && FORMULA_PREFIX.test(text)) {
		text = `'${text}`;
	}
	return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialise one record (with the trailing CRLF). */
export function formatCsvRow(cells: readonly CsvCell[], options?: CsvWriteOptions): string {
	return `${cells.map((cell) => formatCsvCell(cell, options)).join(",")}${CRLF}`;
}

/** Whole document from a header + rows (no BOM — prepend `CSV_BOM` if wanted). */
export function toCsv(header: readonly string[], rows: Iterable<readonly CsvCell[]>, options?: CsvWriteOptions): string {
	let out = formatCsvRow(header, options);
	for (const row of rows) {
		out += formatCsvRow(row, options);
	}
	return out;
}

export interface CsvColumn<T> {
	header: string;
	value: (item: T) => CsvCell;
}

/** Header row for typed columns. */
export function csvHeaderRow<T>(columns: readonly CsvColumn<T>[]): string {
	return formatCsvRow(columns.map((column) => column.header));
}

/** One data row for typed columns. */
export function csvDataRow<T>(columns: readonly CsvColumn<T>[], item: T): string {
	return formatCsvRow(columns.map((column) => column.value(item)));
}

/** Parse CSV text into rows of raw string fields. Blank trailing lines are dropped. */
export function parseCsv(input: string): string[][] {
	const text = input.startsWith(CSV_BOM) ? input.slice(CSV_BOM.length) : input;
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let inQuotes = false;
	let fieldStarted = false;

	const endField = () => {
		row.push(field);
		field = "";
		fieldStarted = false;
	};
	const endRow = () => {
		endField();
		rows.push(row);
		row = [];
	};

	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (inQuotes) {
			if (char === '"') {
				if (text[index + 1] === '"') {
					field += '"';
					index += 1;
				} else {
					inQuotes = false;
				}
			} else {
				field += char;
			}
			continue;
		}
		if (char === '"' && !fieldStarted && field.length === 0) {
			inQuotes = true;
			fieldStarted = true;
			continue;
		}
		if (char === ",") {
			endField();
			continue;
		}
		if (char === "\r" || char === "\n") {
			if (char === "\r" && text[index + 1] === "\n") {
				index += 1;
			}
			endRow();
			continue;
		}
		field += char;
		fieldStarted = true;
	}
	if (inQuotes || field.length > 0 || fieldStarted || row.length > 0) {
		endRow();
	}
	// Drop blank lines (a lone empty field), e.g. the final CRLF or spacer rows.
	return rows.filter((cells) => !(cells.length === 1 && cells[0] === ""));
}

export interface ParsedCsvRecords {
	header: string[];
	/** Each record keyed by trimmed header; `line` is the 1-based row number (header = row 1). */
	records: Array<{ line: number; values: Record<string, string> }>;
}

/** Parse CSV with a header row into keyed records (headers trimmed; `'` formula guard removed). */
export function parseCsvRecords(input: string): ParsedCsvRecords {
	const rows = parseCsv(input);
	const header = (rows[0] ?? []).map((cell) => cell.trim());
	const records = rows.slice(1).map((cells, index) => {
		const values: Record<string, string> = {};
		header.forEach((key, column) => {
			if (key) values[key] = unescapeCsvFormula(cells[column] ?? "");
		});
		return { line: index + 2, values };
	});
	return { header, records };
}

/** Reverse the writer's formula guard (`'=SUM` → `=SUM`) so round-trips are lossless. */
export function unescapeCsvFormula(value: string): string {
	return value.length > 1 && value.startsWith("'") && FORMULA_PREFIX.test(value.slice(1)) ? value.slice(1) : value;
}
