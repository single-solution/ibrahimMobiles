/**
 * SKU-level (variant) catalog reads shared by the products CSV export and the
 * variant CSV import. Label maps (brand / category / grade) are small
 * collections, loaded once per request.
 */
import { Brand, Category, Grade, Product } from "@store/db";

import { csvAttributes } from "@/lib/csv/csvFormat";

import type { CurrentVariantState } from "./variantImport";

export interface CatalogLabelMaps {
	brandName: (brandSlug: string) => string;
	categoryLabel: (categorySlug: string) => string;
	gradeLabel: (categorySlug: string, gradeSlug: string) => string;
}

export async function loadCatalogLabelMaps(): Promise<CatalogLabelMaps> {
	const [brands, categories, grades] = await Promise.all([
		Brand.find().select({ slug: 1, name: 1 }).lean<Array<{ slug: string; name: string }>>(),
		Category.find().select({ slug: 1, label: 1 }).lean<Array<{ slug: string; label: string }>>(),
		Grade.find().select({ slug: 1, label: 1, categorySlug: 1 }).lean<Array<{ slug: string; label: string; categorySlug: string }>>(),
	]);
	const brandMap = new Map(brands.map((brand) => [brand.slug, brand.name]));
	const categoryMap = new Map(categories.map((category) => [category.slug, category.label]));
	const gradeMap = new Map(grades.map((grade) => [`${grade.categorySlug}:${grade.slug}`, grade.label]));
	return {
		brandName: (slug) => brandMap.get(slug) ?? slug,
		categoryLabel: (slug) => categoryMap.get(slug) ?? slug,
		gradeLabel: (categorySlug, gradeSlug) => gradeMap.get(`${categorySlug}:${gradeSlug}`) ?? gradeSlug,
	};
}

export interface CatalogVariantLean {
	_id: { toString(): string; getTimestamp?: () => Date };
	gradeSlug: string;
	priceRupees: number;
	quantity: number;
	forceOutOfStock?: boolean;
	warrantyDays?: number;
	attributes?: Record<string, string | string[]>;
	attributeDisplay?: Record<string, string>;
	costRupees?: number | null;
	restockedAt?: Date;
}

export interface CatalogProductLean {
	_id: { toString(): string };
	name: string;
	slug: string;
	brandSlug: string;
	categorySlug: string;
	isActive?: boolean;
	isArchived?: boolean;
	variants?: CatalogVariantLean[];
}

export const CATALOG_PRODUCT_PROJECTION = {
	name: 1,
	slug: 1,
	brandSlug: 1,
	categorySlug: 1,
	isActive: 1,
	isArchived: 1,
	variants: 1,
} as const;

export function variantLabel(labels: CatalogLabelMaps, product: Pick<CatalogProductLean, "categorySlug">, variant: CatalogVariantLean): string {
	return [labels.gradeLabel(product.categorySlug, variant.gradeSlug), csvAttributes(variant.attributes, variant.attributeDisplay)].filter(Boolean).join(" · ");
}

/** Current state of the given variants (by id), for the import preview / apply. */
export async function loadVariantStates(variantIds: readonly string[]): Promise<Map<string, CurrentVariantState>> {
	const states = new Map<string, CurrentVariantState>();
	if (variantIds.length === 0) {
		return states;
	}
	const [labels, products] = await Promise.all([
		loadCatalogLabelMaps(),
		Product.find({ "variants._id": { $in: variantIds } })
			.select(CATALOG_PRODUCT_PROJECTION)
			.lean<CatalogProductLean[]>(),
	]);
	const wanted = new Set(variantIds.map((id) => id.toLowerCase()));
	for (const product of products) {
		for (const variant of product.variants ?? []) {
			const id = variant._id.toString().toLowerCase();
			if (!wanted.has(id)) continue;
			states.set(id, {
				productId: product._id.toString(),
				productName: product.name,
				variantId: id,
				variantLabel: variantLabel(labels, product, variant),
				priceRupees: variant.priceRupees,
				quantity: variant.quantity ?? 0,
				forceOutOfStock: variant.forceOutOfStock === true,
			});
		}
	}
	return states;
}
