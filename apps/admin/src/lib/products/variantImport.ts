/**
 * Variant bulk update from CSV — pure parsing, validation and diffing
 * (unit-tested). The route loads current variants and applies rows.
 *
 * Columns (header row required, extra columns ignored — so a products export
 * can be edited and re-imported as is):
 *   variant_id          required — the variant `_id`
 *   product_id          optional — cross-checked when present
 *   price_rupees        optional — whole rupees, ≥ 0
 *   quantity            optional — whole units, ≥ 0
 *   force_out_of_stock  optional — true/false, yes/no, 1/0
 * A blank cell means "leave unchanged".
 */
import { csvHeaderRow, parseCsvRecords, type CsvColumn } from "@store/shared";

export const VARIANT_IMPORT_HEADERS = {
	variantId: "variant_id",
	productId: "product_id",
	productName: "product_name",
	variantLabel: "variant",
	price: "price_rupees",
	quantity: "quantity",
	forceOutOfStock: "force_out_of_stock",
} as const;

/** Keep one import inside a single request. */
export const VARIANT_IMPORT_MAX_ROWS = 2000;
/** Upload size cap (characters of CSV text). */
export const VARIANT_IMPORT_MAX_CHARS = 2_000_000;

const MAX_PRICE_RUPEES = 100_000_000;
const MAX_QUANTITY = 100_000;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

export interface VariantImportIntent {
	line: number;
	variantId: string;
	productId?: string;
	priceRupees?: number;
	quantity?: number;
	forceOutOfStock?: boolean;
}

export interface VariantImportIssue {
	line: number;
	message: string;
}

export interface ParsedVariantImport {
	intents: VariantImportIntent[];
	errors: VariantImportIssue[];
	/** Fatal file-level problem (missing columns, too many rows, empty file). */
	fileError?: string;
}

function parseWholeNumber(raw: string, max: number): number | null {
	const cleaned = raw.replace(/[\s,]/g, "");
	if (!/^\d+$/.test(cleaned)) {
		return null;
	}
	const value = Number(cleaned);
	return Number.isSafeInteger(value) && value <= max ? value : null;
}

const TRUE_VALUES = new Set(["true", "yes", "y", "1"]);
const FALSE_VALUES = new Set(["false", "no", "n", "0"]);

function parseBoolean(raw: string): boolean | null {
	const value = raw.trim().toLowerCase();
	if (TRUE_VALUES.has(value)) return true;
	if (FALSE_VALUES.has(value)) return false;
	return null;
}

export function parseVariantImport(csvText: string): ParsedVariantImport {
	if (csvText.length > VARIANT_IMPORT_MAX_CHARS) {
		return { intents: [], errors: [], fileError: "The file is too large — split it into smaller files." };
	}
	const { header, records } = parseCsvRecords(csvText);
	if (header.length === 0 || records.length === 0) {
		return { intents: [], errors: [], fileError: "The file has no data rows." };
	}
	const headers = new Set(header.map((cell) => cell.toLowerCase()));
	if (!headers.has(VARIANT_IMPORT_HEADERS.variantId)) {
		return { intents: [], errors: [], fileError: `Missing the "${VARIANT_IMPORT_HEADERS.variantId}" column — start from the template or a products export.` };
	}
	const editable = [VARIANT_IMPORT_HEADERS.price, VARIANT_IMPORT_HEADERS.quantity, VARIANT_IMPORT_HEADERS.forceOutOfStock];
	if (!editable.some((column) => headers.has(column))) {
		return { intents: [], errors: [], fileError: `Add at least one of: ${editable.join(", ")}.` };
	}
	if (records.length > VARIANT_IMPORT_MAX_ROWS) {
		return { intents: [], errors: [], fileError: `At most ${VARIANT_IMPORT_MAX_ROWS} rows per import (this file has ${records.length}).` };
	}

	const intents: VariantImportIntent[] = [];
	const errors: VariantImportIssue[] = [];
	const seen = new Map<string, number>();

	for (const { line, values } of records) {
		const read = (column: string) => {
			const key = Object.keys(values).find((candidate) => candidate.toLowerCase() === column);
			return key ? values[key].trim() : "";
		};
		const variantId = read(VARIANT_IMPORT_HEADERS.variantId);
		const rawPrice = read(VARIANT_IMPORT_HEADERS.price);
		const rawQuantity = read(VARIANT_IMPORT_HEADERS.quantity);
		const rawForce = read(VARIANT_IMPORT_HEADERS.forceOutOfStock);
		const productId = read(VARIANT_IMPORT_HEADERS.productId);

		if (!variantId && !rawPrice && !rawQuantity && !rawForce) {
			continue; // fully blank row
		}
		const rowErrors: string[] = [];
		if (!OBJECT_ID_PATTERN.test(variantId)) {
			rowErrors.push("variant_id is missing or not a valid id.");
		} else if (seen.has(variantId.toLowerCase())) {
			rowErrors.push(`Duplicate variant_id (also on row ${seen.get(variantId.toLowerCase())}).`);
		}
		if (productId && !OBJECT_ID_PATTERN.test(productId)) {
			rowErrors.push("product_id is not a valid id.");
		}

		const intent: VariantImportIntent = { line, variantId: variantId.toLowerCase() };
		if (productId && OBJECT_ID_PATTERN.test(productId)) intent.productId = productId.toLowerCase();
		if (rawPrice) {
			const price = parseWholeNumber(rawPrice, MAX_PRICE_RUPEES);
			if (price === null) rowErrors.push(`price_rupees "${rawPrice}" must be a whole number of rupees.`);
			else intent.priceRupees = price;
		}
		if (rawQuantity) {
			const quantity = parseWholeNumber(rawQuantity, MAX_QUANTITY);
			if (quantity === null) rowErrors.push(`quantity "${rawQuantity}" must be a whole number from 0 to ${MAX_QUANTITY}.`);
			else intent.quantity = quantity;
		}
		if (rawForce) {
			const force = parseBoolean(rawForce);
			if (force === null) rowErrors.push(`force_out_of_stock "${rawForce}" must be true or false.`);
			else intent.forceOutOfStock = force;
		}
		if (rowErrors.length > 0) {
			errors.push(...rowErrors.map((message) => ({ line, message })));
			continue;
		}
		seen.set(intent.variantId, line);
		intents.push(intent);
	}
	return { intents, errors };
}

export interface CurrentVariantState {
	productId: string;
	productName: string;
	variantId: string;
	variantLabel: string;
	priceRupees: number;
	quantity: number;
	forceOutOfStock: boolean;
}

export type ImportField = "priceRupees" | "quantity" | "forceOutOfStock";

export interface ImportPreviewRow {
	line: number;
	variantId: string;
	productId?: string;
	productName?: string;
	variantLabel?: string;
	status: "change" | "unchanged" | "error";
	changes: Array<{ field: ImportField; from: number | boolean; to: number | boolean }>;
	errors: string[];
	/** Stock seen at preview time — the apply step only writes while it is unchanged. */
	expectedQuantity?: number;
}

export interface ImportPreview {
	fileError?: string;
	rows: ImportPreviewRow[];
	summary: { changes: number; unchanged: number; errors: number };
}

export function buildImportPreview(parsed: ParsedVariantImport, current: ReadonlyMap<string, CurrentVariantState>): ImportPreview {
	if (parsed.fileError) {
		return { fileError: parsed.fileError, rows: [], summary: { changes: 0, unchanged: 0, errors: 0 } };
	}
	const rows: ImportPreviewRow[] = [];
	const errorsByLine = new Map<number, string[]>();
	for (const issue of parsed.errors) {
		errorsByLine.set(issue.line, [...(errorsByLine.get(issue.line) ?? []), issue.message]);
	}
	for (const [line, messages] of errorsByLine) {
		rows.push({ line, variantId: "", status: "error", changes: [], errors: messages });
	}
	for (const intent of parsed.intents) {
		const state = current.get(intent.variantId);
		if (!state) {
			rows.push({ line: intent.line, variantId: intent.variantId, status: "error", changes: [], errors: ["No variant with this id (deleted, or from another store)."] });
			continue;
		}
		const base = { line: intent.line, variantId: intent.variantId, productId: state.productId, productName: state.productName, variantLabel: state.variantLabel };
		if (intent.productId && intent.productId !== state.productId.toLowerCase()) {
			rows.push({ ...base, status: "error", changes: [], errors: ["product_id doesn't match this variant's product."] });
			continue;
		}
		const changes: ImportPreviewRow["changes"] = [];
		if (intent.priceRupees !== undefined && intent.priceRupees !== state.priceRupees) {
			changes.push({ field: "priceRupees", from: state.priceRupees, to: intent.priceRupees });
		}
		if (intent.quantity !== undefined && intent.quantity !== state.quantity) {
			changes.push({ field: "quantity", from: state.quantity, to: intent.quantity });
		}
		if (intent.forceOutOfStock !== undefined && intent.forceOutOfStock !== state.forceOutOfStock) {
			changes.push({ field: "forceOutOfStock", from: state.forceOutOfStock, to: intent.forceOutOfStock });
		}
		rows.push({ ...base, status: changes.length > 0 ? "change" : "unchanged", changes, errors: [], expectedQuantity: state.quantity });
	}
	rows.sort((a, b) => a.line - b.line);
	return {
		rows,
		summary: {
			changes: rows.filter((row) => row.status === "change").length,
			unchanged: rows.filter((row) => row.status === "unchanged").length,
			errors: rows.filter((row) => row.status === "error").length,
		},
	};
}

/** Mongo `$set` for one preview row (positional on the matched variant). */
export function importRowSet(row: ImportPreviewRow, now: Date): Record<string, unknown> {
	const set: Record<string, unknown> = {};
	for (const change of row.changes) {
		set[`variants.$.${change.field}`] = change.to;
		if (change.field === "quantity" && typeof change.to === "number" && typeof change.from === "number" && change.to > change.from) {
			set["variants.$.restockedAt"] = now;
		}
	}
	return set;
}

/** Header-only template (a products export is also a valid, pre-filled template). */
export function variantImportTemplate(): string {
	const columns: CsvColumn<Record<string, string>>[] = [
		VARIANT_IMPORT_HEADERS.variantId,
		VARIANT_IMPORT_HEADERS.productId,
		VARIANT_IMPORT_HEADERS.productName,
		VARIANT_IMPORT_HEADERS.variantLabel,
		VARIANT_IMPORT_HEADERS.price,
		VARIANT_IMPORT_HEADERS.quantity,
		VARIANT_IMPORT_HEADERS.forceOutOfStock,
	].map((header) => ({ header, value: (row: Record<string, string>) => row[header] }));
	return csvHeaderRow(columns);
}
