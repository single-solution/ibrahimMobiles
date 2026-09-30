/** Shared types for the `/products/new` form draft and its validation results. */

import type { ProductAttributeConfig, SeoMeta } from "@store/shared";
import type { GalleryImage } from "@/components/shared/uploads/imageStaging";

import type { AdminAttribute, AdminBrand, AdminCategory, AdminGrade } from "@/types/models";

/** Persisted attribute map: one value or several (e.g. three colors on one variant). */
export type VariantAttributeValue = string | string[];
export type VariantAttributesMap = Record<string, VariantAttributeValue>;

export interface VariantDraft {
	/** Local-only React key so the same draft can be re-rendered after edits. */
	uid: string;
	gradeSlug: string;
	priceRupees: number;
	quantity: number;
	/** Force sold out on storefront without changing `quantity`. */
	forceOutOfStock: boolean;
	warrantyDays: number | null;
	/** Optional unit cost for margin reports (admin-only; `null` = not set). */
	costRupees?: number | null;
	attributes: Record<string, string>;
	attributeDisplay?: Record<string, string>;
	/** Multiple global option values for one attribute on this variant (e.g. 3 colors). */
	attributesMulti?: Record<string, string[]>;
}

export interface ProductDraft {
	categorySlug: string;
	brandSlug: string;
	name: string;
	seo: SeoMeta;
	variants: VariantDraft[];
	/** Ordered product gallery — single gallery per product, shared by every variant. */
	images: GalleryImage[];
}

/** Per-category data the form needs to render. Loaded via the server page. */
export interface CategorySurface {
	category: AdminCategory;
	brands: AdminBrand[];
	grades: AdminGrade[];
	attributes: AdminAttribute[];
}

/** Merge single- and multi-select fields into the API/storefront attribute map. */
export interface DescribeVariantDraftLabelOptions {
	productConfig?: ProductAttributeConfig;
	/** Omit attributes whose product option pool has only one choice (sidebar summaries). */
	hideSingularPoolAttributes?: boolean;
}

export interface ProductValidationError {
	/** Path like "name", "variants.0.gradeSlug", "variants.1.attributes.storage". */
	path: string;
	message: string;
}

export interface ProductValidationOk {
	ok: true;
	payload: {
		name: string;
		categorySlug: string;
		brandSlug: string;
		variants: Array<{
			gradeSlug: string;
			priceRupees: number;
			quantity: number;
			forceOutOfStock: boolean;
			warrantyDays?: number;
			/** `null` clears a stored cost. */
			costRupees?: number | null;
			attributes: VariantAttributesMap;
			attributeDisplay?: Record<string, string>;
		}>;
		seo?: SeoMeta;
	};
}

export interface ProductValidationFail {
	ok: false;
	errors: ProductValidationError[];
}

export interface ShellValidationOk {
	ok: true;
	payload: {
		name: string;
		categorySlug: string;
		brandSlug: string;
	};
}
