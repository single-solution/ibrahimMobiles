/**
 * POST /api/products/import — variant price / quantity / sold-out bulk update
 * from CSV (see `lib/products/variantImport.ts` for the columns).
 *
 *   { mode: "preview", csv }                       → dry run: diff table + row errors, nothing written
 *   { mode: "apply", csv, expectedQuantities }     → apply the rows that still validate
 *
 * Apply is atomic **per row**: one conditional `updateOne` per variant that
 * only matches while the variant's `quantity` is still what the preview saw
 * (`expectedQuantities[variantId]`), so a checkout that sold a unit between
 * preview and apply turns that row into a conflict instead of being
 * overwritten. Price-summary middleware runs (no bulkWrite), the activity log
 * records the import, and the storefront `catalog` cache tag is busted.
 * Back-in-stock / price-drop alerts are dispatched per touched product from
 * `after()`, diffed against a variant snapshot taken just before the writes.
 */
import { after } from "next/server";

import { connectDB, dispatchStockAlertsForProduct, handleMongoError, Product, snapshotVariantCommerce, type VariantCommerceSnapshot } from "@store/db";
import { badRequest, isValidId, logger, ok, parseBody } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { loadVariantStates } from "@/lib/products/variantCatalogRows";
import { buildImportPreview, importRowSet, parseVariantImport, VARIANT_IMPORT_MAX_CHARS } from "@/lib/products/variantImport";
import { productIndexNowPaths, scheduleIndexNow } from "@/lib/seo/seoUrlHistory";
import { recordActivity } from "@/lib/services/activityLog";

export const runtime = "nodejs";
export const maxDuration = 60;

interface ImportBody {
	mode?: unknown;
	csv?: unknown;
	expectedQuantities?: unknown;
}

export interface VariantImportApplyRow {
	line: number;
	variantId: string;
	productName?: string;
	outcome: "applied" | "conflict" | "failed" | "skipped";
	message?: string;
}

const ACTIVITY_PRODUCT_NAMES_MAX = 10;

function readExpectedQuantities(raw: unknown): Map<string, number> {
	const out = new Map<string, number>();
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return out;
	}
	for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
		if (isValidId(id) && typeof value === "number" && Number.isInteger(value) && value >= 0) {
			out.set(id.toLowerCase(), value);
		}
	}
	return out;
}

/** Product id → variant price/stock snapshot, for the back-in-stock / price-drop diff. */
async function snapshotProductsCommerce(productIds: ReadonlyArray<string | undefined>): Promise<Map<string, VariantCommerceSnapshot>> {
	const ids = [...new Set(productIds.filter((id): id is string => Boolean(id && isValidId(id))))];
	const out = new Map<string, VariantCommerceSnapshot>();
	if (ids.length === 0) {
		return out;
	}
	const docs = await Product.find({ _id: { $in: ids } })
		.select({ "variants._id": 1, "variants.priceRupees": 1, "variants.quantity": 1, "variants.forceOutOfStock": 1 })
		.lean<Array<{ _id: unknown; variants?: Array<{ _id?: unknown; priceRupees?: number; quantity?: number; forceOutOfStock?: boolean }> }>>();
	for (const doc of docs) {
		out.set(String(doc._id), snapshotVariantCommerce(doc.variants));
	}
	return out;
}

export async function POST(request: Request) {
	const { actor, response } = await requireSession("product_update");
	if (response) {
		return response;
	}

	const body = await parseBody<ImportBody>(request);
	if (body instanceof Response) {
		return body;
	}
	const mode = body.mode === "apply" ? "apply" : body.mode === "preview" ? "preview" : null;
	if (!mode) {
		return badRequest('mode must be "preview" or "apply".');
	}
	if (typeof body.csv !== "string" || body.csv.trim().length === 0) {
		return badRequest("Upload a CSV file.");
	}
	if (body.csv.length > VARIANT_IMPORT_MAX_CHARS) {
		return badRequest("The file is too large — split it into smaller files.");
	}

	try {
		await connectDB();
		const parsed = parseVariantImport(body.csv);
		const current = await loadVariantStates(parsed.intents.map((intent) => intent.variantId));
		const preview = buildImportPreview(parsed, current);
		if (mode === "preview" || preview.fileError) {
			return ok(preview);
		}

		const expected = readExpectedQuantities(body.expectedQuantities);
		const now = new Date();
		const results: VariantImportApplyRow[] = [];
		const touchedProducts = new Map<string, string>();
		const commerceBefore = await snapshotProductsCommerce(preview.rows.filter((row) => row.status === "change").map((row) => row.productId));

		for (const row of preview.rows) {
			if (row.status !== "change") {
				results.push({
					line: row.line,
					variantId: row.variantId,
					productName: row.productName,
					outcome: row.status === "error" ? "failed" : "skipped",
					message: row.errors.join(" ") || undefined,
				});
				continue;
			}
			// Guard on the quantity the operator reviewed; fall back to the value just read.
			const expectedQuantity = expected.get(row.variantId) ?? row.expectedQuantity ?? 0;
			if (row.expectedQuantity !== undefined && row.expectedQuantity !== expectedQuantity) {
				results.push({
					line: row.line,
					variantId: row.variantId,
					productName: row.productName,
					outcome: "conflict",
					message: `Stock changed since the preview (now ${row.expectedQuantity}). Re-run the preview.`,
				});
				continue;
			}
			try {
				const update = await Product.updateOne(
					{ _id: row.productId, variants: { $elemMatch: { _id: row.variantId, quantity: expectedQuantity } } },
					{ $set: importRowSet(row, now) },
					{ runValidators: true },
				);
				if (update.matchedCount === 0) {
					results.push({
						line: row.line,
						variantId: row.variantId,
						productName: row.productName,
						outcome: "conflict",
						message: "Stock changed while importing. Re-run the preview.",
					});
					continue;
				}
				results.push({ line: row.line, variantId: row.variantId, productName: row.productName, outcome: "applied" });
				if (row.productId) touchedProducts.set(row.productId, row.productName ?? row.productId);
			} catch (error) {
				logger.error({ error, variantId: row.variantId }, "variant-import: row update failed");
				results.push({ line: row.line, variantId: row.variantId, productName: row.productName, outcome: "failed", message: "Could not save this row." });
			}
		}

		const applied = results.filter((row) => row.outcome === "applied").length;
		if (applied > 0) {
			const names = [...touchedProducts.values()];
			await recordActivity({
				actor,
				action: "imported",
				resourceType: "product",
				resourceId: "variant-import",
				resourceLabel: "Variant CSV import",
				detail: `${applied} variant${applied === 1 ? "" : "s"} updated across ${names.length} product${names.length === 1 ? "" : "s"}: ${names.slice(0, ACTIVITY_PRODUCT_NAMES_MAX).join(", ")}${names.length > ACTIVITY_PRODUCT_NAMES_MAX ? "…" : ""}`,
			});
			bustAdminCaches([STOREFRONT_TAGS.catalog]);
			const touchedDocs = await Product.find({ _id: { $in: [...touchedProducts.keys()] } })
				.select({ slug: 1, categorySlug: 1 })
				.lean<Array<{ slug: string; categorySlug: string }>>()
				.catch(() => []);
			scheduleIndexNow(touchedDocs.flatMap((doc) => productIndexNowPaths(doc)));
			const alertTargets = [...touchedProducts.keys()].flatMap((productId) => {
				const before = commerceBefore.get(productId);
				return before ? [{ productId, before }] : [];
			});
			after(async () => {
				for (const { productId, before } of alertTargets) {
					await dispatchStockAlertsForProduct(productId, before);
				}
			});
		}

		return ok({
			applied,
			conflicts: results.filter((row) => row.outcome === "conflict").length,
			failed: results.filter((row) => row.outcome === "failed").length,
			skipped: results.filter((row) => row.outcome === "skipped").length,
			rows: results,
		});
	} catch (error) {
		return handleMongoError(error);
	}
}
