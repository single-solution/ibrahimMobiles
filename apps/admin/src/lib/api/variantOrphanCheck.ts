import { NextResponse } from "next/server";
import { isOptionInProductPool, isProductCustomOptionValue, type ProductAttributeConfig } from "@store/shared";

/**
 * Guards for catalog edits that would leave existing variants pointing at
 * attribute values that no longer exist (removed global options, or a
 * product's attribute subset / option pool narrowed underneath them).
 */

export interface OrphanedVariantRef {
	productId: string;
	productName: string;
	variantId: string;
	attributeSlug: string;
	values: string[];
}

interface VariantLike {
	_id: { toString(): string };
	attributes?: Record<string, string | string[]>;
}

function valuesOf(raw: string | string[] | undefined): string[] {
	if (Array.isArray(raw)) return raw.filter((value) => typeof value === "string" && value.length > 0);
	return typeof raw === "string" && raw.length > 0 ? [raw] : [];
}

/** Variants whose attribute values fall outside the product's (new) config. */
export function findVariantsOrphanedByConfig(product: { id: string; name: string; variants?: VariantLike[] }, config: ProductAttributeConfig): OrphanedVariantRef[] {
	const enabledSlugs = new Set(config.attributeSlugs);
	const orphaned: OrphanedVariantRef[] = [];
	for (const variant of product.variants ?? []) {
		for (const [slug, raw] of Object.entries(variant.attributes ?? {})) {
			const values = valuesOf(raw);
			if (values.length === 0) continue;
			const missing = enabledSlugs.has(slug) ? values.filter((value) => !isOptionInProductPool(config, slug, value) && !isProductCustomOptionValue(config, slug, value)) : values;
			if (missing.length > 0) {
				orphaned.push({ productId: product.id, productName: product.name, variantId: variant._id.toString(), attributeSlug: slug, values: missing });
			}
		}
	}
	return orphaned;
}

/** Variants (across products) that use any of `values` for attribute `slug`. */
export function findVariantsUsingValues(
	products: Array<{ _id: { toString(): string }; name: string; variants?: VariantLike[] }>,
	slug: string,
	values: ReadonlySet<string>,
): OrphanedVariantRef[] {
	const orphaned: OrphanedVariantRef[] = [];
	for (const product of products) {
		for (const variant of product.variants ?? []) {
			const used = valuesOf(variant.attributes?.[slug]).filter((value) => values.has(value));
			if (used.length > 0) {
				orphaned.push({ productId: product._id.toString(), productName: product.name, variantId: variant._id.toString(), attributeSlug: slug, values: used });
			}
		}
	}
	return orphaned;
}

const MAX_LISTED = 5;

/** 409 whose message names the first few affected products and whose body lists them all. */
export function orphanedVariantsConflict(action: string, affected: OrphanedVariantRef[]): NextResponse {
	const productNames = [...new Set(affected.map((row) => row.productName))];
	const listed = productNames.slice(0, MAX_LISTED).join(", ");
	const more = productNames.length > MAX_LISTED ? ` and ${productNames.length - MAX_LISTED} more` : "";
	const variantCount = new Set(affected.map((row) => row.variantId)).size;
	const message = `${action} would orphan ${variantCount} variant${variantCount === 1 ? "" : "s"} on ${listed}${more}. Update or remove those variants first.`;
	return NextResponse.json({ error: message, affected }, { status: 409, headers: { "Cache-Control": "no-store" } });
}
