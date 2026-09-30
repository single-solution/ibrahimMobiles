import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

import { slugify } from "@store/shared";
import type { SeoMeta, StoredImage } from "@store/shared";

import { applyProductPriceSummaryHooks } from "../productPriceSummary";
import { seoSchema } from "../schemas/seoSchema";
import { storedImageSchema } from "../schemas/storedImageSchema";

/**
 * A catalog listing. A `Product` is a thin shell: an identity (name +
 * slug), a category + brand assignment, some flags, an ordered photo
 * gallery, and a list of variants. **Photos live at the product level
 * only.** Variants are pure inventory + attribute rows — no per-grade and
 * no per-variant images.
 *
 * Product-level fields intentionally stay small:
 *   - `modelName` → renamed `name`.
 *   - `images[]` — one ordered gallery for the whole product.
 *   - `highlights` → not used by the new storefront PDP design.
 *   - `attributes` (product-level dict) → all attributes are variant-scoped now.
 *   - Category-specific details live on category-defined `Attribute` rows.
 */

/**
 * Variant — the unit of inventory + dynamic attributes. Every stock change
 * happens at the variant level. Photos live on `Product.images` and apply
 * to every variant of the product.
 */
export interface VariantAttributes {
	/** Mongoose-generated when pushing into the parent doc. */
	_id?: mongoose.Types.ObjectId;
	gradeSlug: string;
	priceRupees: number;
	quantity: number;
	/** When true, storefront treats variant as sold out; `quantity` is unchanged. */
	forceOutOfStock: boolean;
	/** Whole days; storefront formats as months + days when ≥ 30. */
	warrantyDays?: number;
	/**
	 * Per-attribute chosen option value. Keys are `Attribute.slug` (per the
	 * product's category); values are option `value` strings from
	 * `Attribute.options[].value`. Usually one string per slug; multiple
	 * global options on the same variant use a string array (e.g. three colors).
	 */
	attributes: Record<string, string | string[]>;
	/**
	 * Display labels for product-only custom attribute values (not in global
	 * Attribute.options). Keys match `attributes` keys.
	 */
	attributeDisplay?: Record<string, string>;
	/**
	 * Optional unit cost (what the store paid) for gross-margin reports.
	 * ADMIN-ONLY — storefront serializers whitelist fields and never emit it.
	 */
	costRupees?: number;
	/**
	 * Last time units were added (quantity increased by an admin edit / CSV
	 * import). Stock-age reports fall back to the variant `_id` timestamp
	 * (creation) when unset.
	 */
	restockedAt?: Date;
}

export interface ProductAttributes {
	slug: string;
	name: string;
	brandSlug: string;
	categorySlug: string;
	isActive: boolean;
	isArchived: boolean;
	isFeatured: boolean;
	/** Ordered product gallery — index `0` is the hero. */
	images: StoredImage[];
	variants: VariantAttributes[];
	/**
	 * Category attribute slugs this product uses. Every product must carry an
	 * explicit list on every product document.
	 */
	attributeSlugs?: string[];
	/** Allowed global option values per attribute slug. */
	attributeOptionPool?: Record<string, string[]>;
	/** Product-only custom options per attribute slug. */
	attributeCustomOptions?: Record<string, Array<{ value: string; label: string }>>;
	/** Default option values pre-filled when authoring new variants. */
	attributeDefaults?: Record<string, string>;
	/**
	 * Optional per-product SEO overrides. When fields are absent the
	 * storefront falls back to auto-generated values built from the
	 * product + brand + category + Settings.
	 */
	seo?: SeoMeta;
	/**
	 * Slugs this product was published under before a rename. The storefront
	 * PDP 308-redirects `/<category>/<oldSlug>` to the current URL so links
	 * and rankings survive slug edits. Maintained by the admin update route.
	 */
	previousSlugs?: string[];
	/**
	 * Denormalised min / max `variants[].priceRupees` for the indexed storefront
	 * price sort. Maintained by `applyProductPriceSummaryHooks` — never write directly.
	 */
	minPriceRupees?: number;
	maxPriceRupees?: number;
	/**
	 * Denormalised mean of APPROVED review ratings (one decimal) and their
	 * count — recomputed on every moderation (`recomputeProductRating`).
	 * Absent / 0 count = no ratings; never shown or marked up otherwise.
	 */
	ratingAverage?: number;
	ratingCount?: number;
}

const variantSchema = new Schema<VariantAttributes>(
	{
		gradeSlug: {
			type: String,
			required: true,
			lowercase: true,
			trim: true,
			maxlength: 64,
		},
		priceRupees: { type: Number, required: true, min: 0 },
		quantity: { type: Number, required: true, min: 0, default: 0 },
		forceOutOfStock: { type: Boolean, required: true, default: false },
		warrantyDays: { type: Number, min: 0 },
		attributes: {
			type: Schema.Types.Mixed,
			required: true,
			default: {} as Record<string, string>,
		},
		attributeDisplay: {
			type: Schema.Types.Mixed,
			default: undefined,
		},
		costRupees: { type: Number, min: 0 },
		restockedAt: { type: Date },
	},
	{ _id: true, timestamps: false },
);

const PRODUCT_SLUG_MAX_LENGTH = 96;

const productSchema = new Schema<ProductAttributes>(
	{
		slug: {
			type: String,
			required: true,
			unique: true,
			lowercase: true,
			trim: true,
			maxlength: PRODUCT_SLUG_MAX_LENGTH,
		},
		name: { type: String, required: true, trim: true, maxlength: 120 },
		brandSlug: {
			type: String,
			required: true,
			lowercase: true,
			trim: true,
			maxlength: 64,
		},
		categorySlug: {
			type: String,
			required: true,
			lowercase: true,
			trim: true,
			maxlength: 64,
		},
		isFeatured: { type: Boolean, required: true, default: false },
		isActive: { type: Boolean, required: true, default: true },
		isArchived: { type: Boolean, required: true, default: false },
		images: {
			type: [storedImageSchema],
			required: true,
			default: [],
		},
		variants: {
			type: [variantSchema],
			default: [],
		},
		attributeSlugs: {
			type: [String],
			default: undefined,
		},
		attributeOptionPool: {
			type: Schema.Types.Mixed,
			default: undefined,
		},
		attributeCustomOptions: {
			type: Schema.Types.Mixed,
			default: undefined,
		},
		attributeDefaults: {
			type: Schema.Types.Mixed,
			default: undefined,
		},
		seo: { type: seoSchema, default: () => ({}) },
		previousSlugs: {
			type: [{ type: String, lowercase: true, trim: true, maxlength: PRODUCT_SLUG_MAX_LENGTH }],
			default: undefined,
		},
		minPriceRupees: { type: Number, min: 0 },
		maxPriceRupees: { type: Number, min: 0 },
		ratingAverage: { type: Number, min: 0, max: 5 },
		ratingCount: { type: Number, min: 0 },
	},
	{ timestamps: true },
);

applyProductPriceSummaryHooks(productSchema);

// Old-slug lookup for PDP redirects (multikey; sparse keeps untouched products out).
productSchema.index({ previousSlugs: 1 }, { sparse: true });

productSchema.pre<HydratedDocument<ProductAttributes>>("validate", async function productSlugAutogen() {
	if (this?.slug && this.slug.length > 0) {
		return;
	}
	if (!this?.name) {
		return;
	}
	this.slug = slugify(this.name, PRODUCT_SLUG_MAX_LENGTH);
});

// Storefront list/sort coverage:
//   • `{ categorySlug, isActive, isArchived, name }` supports name-asc sort.
//   • `{ categorySlug, isActive, isArchived, createdAt:-1 }` covers the
//     dominant "newest first" path used by home + default /shop/[slug].
//   • `{ categorySlug, isActive, isArchived, isFeatured:-1, createdAt:-1 }`
//     covers the featured rail.
//   • `{ brandSlug, name }` for the brand landing path.
productSchema.index({ categorySlug: 1, isActive: 1, isArchived: 1, name: 1 });
productSchema.index({ categorySlug: 1, isActive: 1, isArchived: 1, createdAt: -1 });
productSchema.index({
	categorySlug: 1,
	isActive: 1,
	isArchived: 1,
	isFeatured: -1,
	createdAt: -1,
});
productSchema.index({ brandSlug: 1, name: 1 });
// Storefront price sort (`price-asc` / `price-desc`) on the stored summary;
// `_id` makes the tie-break part of the index so no blocking sort remains.
productSchema.index({ categorySlug: 1, isActive: 1, isArchived: 1, minPriceRupees: 1, createdAt: -1, _id: -1 });
productSchema.index({ categorySlug: 1, isActive: 1, isArchived: 1, minPriceRupees: -1, createdAt: -1, _id: -1 });
// Admin list coverage: cross-category "all products" sort by recency.
productSchema.index({ isArchived: 1, createdAt: -1 });

export const Product: Model<ProductAttributes> = (mongoose.models.Product as Model<ProductAttributes>) ?? mongoose.model<ProductAttributes>("Product", productSchema);
