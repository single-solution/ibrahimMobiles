/**
 * GET /api/products/export — streamed SKU-level catalog CSV: one row per
 * variant with product, grade, attributes, price, quantity, sold-out switch,
 * warranty, cost and restock date. The file doubles as a pre-filled import
 * sheet for `POST /api/products/import` (extra columns are ignored there).
 * Includes cost prices → needs `product_view` + `data_export`; `no-store`.
 *
 * `?archived=1` includes archived products (default: excluded).
 */
import { connectDB, Product } from "@store/db";
import { csvDataRow, csvHeaderRow, type CsvColumn } from "@store/shared";

import { csvAttributes, csvStoreDateTime, csvWholeNumber } from "@/lib/csv/csvFormat";
import { csvFilename, streamCsvResponse } from "@/lib/csv/csvResponse";
import { recordExport, requireExportSession } from "@/lib/csv/exportGuard";
import {
	CATALOG_PRODUCT_PROJECTION,
	loadCatalogLabelMaps,
	variantLabel,
	type CatalogLabelMaps,
	type CatalogProductLean,
	type CatalogVariantLean,
} from "@/lib/products/variantCatalogRows";
import { VARIANT_IMPORT_HEADERS } from "@/lib/products/variantImport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface VariantRow {
	product: CatalogProductLean;
	variant: CatalogVariantLean;
	labels: CatalogLabelMaps;
}

function variantCreatedAt(variant: CatalogVariantLean): Date | undefined {
	return typeof variant._id.getTimestamp === "function" ? variant._id.getTimestamp() : undefined;
}

const COLUMNS: CsvColumn<VariantRow>[] = [
	{ header: VARIANT_IMPORT_HEADERS.variantId, value: ({ variant }) => variant._id.toString() },
	{ header: VARIANT_IMPORT_HEADERS.productId, value: ({ product }) => product._id.toString() },
	{ header: VARIANT_IMPORT_HEADERS.productName, value: ({ product }) => product.name },
	{ header: VARIANT_IMPORT_HEADERS.variantLabel, value: ({ product, variant, labels }) => variantLabel(labels, product, variant) },
	{ header: VARIANT_IMPORT_HEADERS.price, value: ({ variant }) => csvWholeNumber(variant.priceRupees) },
	{ header: VARIANT_IMPORT_HEADERS.quantity, value: ({ variant }) => variant.quantity ?? 0 },
	{ header: VARIANT_IMPORT_HEADERS.forceOutOfStock, value: ({ variant }) => variant.forceOutOfStock === true },
	{ header: "product_slug", value: ({ product }) => product.slug },
	{ header: "category", value: ({ product, labels }) => labels.categoryLabel(product.categorySlug) },
	{ header: "brand", value: ({ product, labels }) => labels.brandName(product.brandSlug) },
	{ header: "grade", value: ({ product, variant, labels }) => labels.gradeLabel(product.categorySlug, variant.gradeSlug) },
	{ header: "attributes", value: ({ variant }) => csvAttributes(variant.attributes, variant.attributeDisplay) },
	{ header: "warranty_days", value: ({ variant }) => variant.warrantyDays ?? "" },
	{ header: "cost_rupees", value: ({ variant }) => csvWholeNumber(variant.costRupees ?? undefined) },
	{ header: "product_active", value: ({ product }) => product.isActive !== false },
	{ header: "product_archived", value: ({ product }) => product.isArchived === true },
	{ header: "variant_created_at", value: ({ variant }) => csvStoreDateTime(variantCreatedAt(variant)) },
	{ header: "restocked_at", value: ({ variant }) => csvStoreDateTime(variant.restockedAt) },
];

export async function GET(request: Request) {
	const { actor, response } = await requireExportSession("product_view");
	if (response) {
		return response;
	}
	const includeArchived = new URL(request.url).searchParams.get("archived") === "1";

	await connectDB();
	const labels = await loadCatalogLabelMaps();

	async function* rows(): AsyncGenerator<string> {
		yield csvHeaderRow(COLUMNS);
		const cursor = Product.find(includeArchived ? {} : { isArchived: { $ne: true } })
			.select(CATALOG_PRODUCT_PROJECTION)
			.sort({ categorySlug: 1, name: 1 })
			.lean<CatalogProductLean[]>()
			.cursor({ batchSize: 200 });
		try {
			for await (const doc of cursor) {
				const product = doc as unknown as CatalogProductLean;
				let chunk = "";
				for (const variant of product.variants ?? []) {
					chunk += csvDataRow(COLUMNS, { product, variant, labels });
				}
				if (chunk) yield chunk;
			}
		} finally {
			await cursor.close();
		}
	}

	recordExport(actor, "product", "Products (SKU) CSV", includeArchived ? "including archived" : undefined);
	return streamCsvResponse(csvFilename("products-skus"), rows());
}
