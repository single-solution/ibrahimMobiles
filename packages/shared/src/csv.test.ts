import { describe, expect, it } from "vitest";

import { CSV_BOM, csvDataRow, csvHeaderRow, formatCsvCell, formatCsvRow, parseCsv, parseCsvRecords, toCsv } from "./csv";

describe("CSV writer", () => {
	it("quotes only when needed and doubles quotes", () => {
		expect(formatCsvCell("plain")).toBe("plain");
		expect(formatCsvCell("a,b")).toBe('"a,b"');
		expect(formatCsvCell('say "hi"')).toBe('"say ""hi"""');
		expect(formatCsvCell("line1\nline2")).toBe('"line1\nline2"');
		expect(formatCsvCell(null)).toBe("");
		expect(formatCsvCell(12500)).toBe("12500");
		expect(formatCsvCell(-3)).toBe("-3");
		expect(formatCsvCell(Number.NaN)).toBe("");
		expect(formatCsvCell(true)).toBe("true");
		expect(formatCsvCell(new Date("2026-09-30T00:00:00.000Z"))).toBe("2026-09-30T00:00:00.000Z");
	});

	it("neutralises formula injection in text cells", () => {
		expect(formatCsvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
		expect(formatCsvCell("+92 300")).toBe("'+92 300");
		expect(formatCsvCell("@x")).toBe("'@x");
		expect(formatCsvCell("=1,2")).toBe(`"'=1,2"`);
		expect(formatCsvCell("=x", { escapeFormulas: false })).toBe("=x");
	});

	it("ends records with CRLF", () => {
		expect(formatCsvRow(["a", 1, null])).toBe("a,1,\r\n");
		expect(toCsv(["h1", "h2"], [["x", "y"]])).toBe("h1,h2\r\nx,y\r\n");
	});

	it("builds typed column rows", () => {
		const columns = [
			{ header: "Name", value: (item: { name: string }) => item.name },
			{ header: "Len", value: (item: { name: string }) => item.name.length },
		];
		expect(csvHeaderRow(columns) + csvDataRow(columns, { name: "Ali, Khan" })).toBe('Name,Len\r\n"Ali, Khan",9\r\n');
	});
});

describe("CSV parser", () => {
	it("handles quotes, embedded separators and line breaks", () => {
		expect(parseCsv('a,"b,c","d ""q"""\r\n"multi\nline",x,\r\n')).toEqual([
			["a", "b,c", 'd "q"'],
			["multi\nline", "x", ""],
		]);
	});

	it("accepts LF / CR endings, a BOM, and a missing final newline", () => {
		expect(parseCsv(`${CSV_BOM}h1,h2\nv1,v2`)).toEqual([
			["h1", "h2"],
			["v1", "v2"],
		]);
		expect(parseCsv("a\rb\r")).toEqual([["a"], ["b"]]);
		expect(parseCsv("")).toEqual([]);
		// A record that is one empty field is indistinguishable from a blank line — dropped.
		expect(parseCsv('""')).toEqual([]);
	});

	it("round-trips the writer output, including formula guards", () => {
		const doc = toCsv(["name", "note"], [["=cmd", 'He said "no", then\nleft']]);
		const parsed = parseCsvRecords(doc);
		expect(parsed.header).toEqual(["name", "note"]);
		expect(parsed.records).toEqual([{ line: 2, values: { name: "=cmd", note: 'He said "no", then\nleft' } }]);
	});

	it("keys records by trimmed header and tolerates short rows", () => {
		expect(parseCsvRecords(" sku , price \nA1\n").records).toEqual([{ line: 2, values: { sku: "A1", price: "" } }]);
	});
});
