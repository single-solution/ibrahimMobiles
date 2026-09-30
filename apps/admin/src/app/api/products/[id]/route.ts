import { Brand, Category, connectDB, getStoreSettings, handleMongoError, Order, Product } from "@store/db";
import {
	badRequest,
	calculateProductSeoScore,
	conflict,
	isValidId,
	isValidationError,
	noContent,
	notFound,
	ok,
	parseBody,
	slugify,
	STORE_SETTING_DEFAULTS,
	validateString,
} from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { type BrandLean } from "@/lib/serializers/brand";
import { toProductResponse, type ProductLean } from "@/lib/serializers/product";
import { recordActivity } from "@/lib/services/activityLog";
import { PRODUCT_FIELD_LIMITS } from "@/lib/api/fieldLimits";
import { parseSeoPayload } from "@/lib/api/seoPayload";
import { regenerateProductSeo } from "@/lib/seo/regenerateProductSeo";
import { syncIntentSurfacesForProduct } from "@/lib/seo/syncIntentSurfacesForProduct";
import { productIndexNowPaths, recordProductSlugChange, scheduleIndexNow } from "@/lib/seo/seoUrlHistory";
import { validateProductAttributeConfig } from "@/lib/api/productAttributeConfigValidation";
import { findVariantsOrphanedByConfig, orphanedVariantsConflict } from "@/lib/api/variantOrphanCheck";

interface RouteContext {
	params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
	const { response } = await requireSession("product_view");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	await connectDB();
	const doc = await Product.findById(id).lean<ProductLean>();
	if (!doc) {
		return notFound("Product not found");
	}

	const brand = await Brand.findOne({
		slug: doc.brandSlug,
		categorySlugs: doc.categorySlug,
	}).lean<BrandLean>();
	return ok(toProductResponse(doc, brand ?? undefined));
}

interface ProductUpdateInput {
	name?: unknown;
	slug?: unknown;
	brandSlug?: unknown;
	categorySlug?: unknown;
	isFeatured?: unknown;
	isActive?: unknown;
	isArchived?: unknown;
	seo?: unknown;
	attributeSlugs?: unknown;
	attributeOptionPool?: unknown;
	attributeCustomOptions?: unknown;
	attributeDefaults?: unknown;
}

export async function PUT(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("product_update");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	const body = await parseBody<ProductUpdateInput>(request);
	if (body instanceof Response) {
		return body;
	}

	const update: Record<string, unknown> = {};

	if (body.name !== undefined) {
		const result = validateString(body.name, {
			label: "Name",
			max: PRODUCT_FIELD_LIMITS.name,
		});
		if (isValidationError(result)) {
			return badRequest(result.error);
		}
		update.name = result;
	}
	if (typeof body.slug === "string" && body.slug.trim().length > 0) {
		update.slug = slugify(body.slug, PRODUCT_FIELD_LIMITS.slug);
	}
	if (typeof body.brandSlug === "string" && body.brandSlug.length > 0) {
		const slug = slugify(body.brandSlug, 64);
		update.brandSlug = slug;
	}
	if (typeof body.categorySlug === "string" && body.categorySlug.length > 0) {
		const slug = slugify(body.categorySlug, 64);
		update.categorySlug = slug;
	}
	if (body.isFeatured !== undefined) {
		update.isFeatured = Boolean(body.isFeatured);
	}
	if (body.isActive !== undefined) {
		update.isActive = Boolean(body.isActive);
	}
	if (body.isArchived !== undefined) {
		update.isArchived = Boolean(body.isArchived);
	}
	if (body.seo !== undefined) {
		const parsed = parseSeoPayload(body.seo);
		if ("response" in parsed) {
			return parsed.response;
		}
		if ("seo" in parsed) {
			update.seo = parsed.seo;
		}
	}

	const hasAttributeConfig =
		body.attributeSlugs !== undefined || body.attributeOptionPool !== undefined || body.attributeCustomOptions !== undefined || body.attributeDefaults !== undefined;

	if (hasAttributeConfig) {
		await connectDB();
		const currentCategory = await Product.findById(id)
			.select("name categorySlug variants._id variants.attributes")
			.lean<{ name: string; categorySlug: string; variants?: Array<{ _id: { toString(): string }; attributes?: Record<string, string | string[]> }> }>();
		if (!currentCategory) {
			return notFound("Product not found");
		}
		const categorySlug = typeof update.categorySlug === "string" ? update.categorySlug : currentCategory.categorySlug;
		const configResult = await validateProductAttributeConfig(body, categorySlug, {
			strictPools: hasAttributeConfig,
		});
		if (!configResult.ok) {
			return badRequest(configResult.error);
		}
		// Same-category edits must not strand values existing variants use
		// (a category change with variants is rejected further down).
		if (categorySlug === currentCategory.categorySlug) {
			const affected = findVariantsOrphanedByConfig({ id, name: currentCategory.name, variants: currentCategory.variants }, configResult.value);
			if (affected.length > 0) {
				return orphanedVariantsConflict("This attribute change", affected);
			}
		}
		update.attributeSlugs = configResult.value.attributeSlugs;
		update.attributeOptionPool = configResult.value.attributeOptionPool;
		update.attributeCustomOptions = configResult.value.attributeCustomOptions ?? {};
		update.attributeDefaults = configResult.value.attributeDefaults ?? {};
	}

	if (Object.keys(update).length === 0) {
		return badRequest("No fields to update.");
	}

	await connectDB();
	try {
		const current = await Product.findById(id)
			.select("slug categorySlug brandSlug variants._id")
			.lean<{ slug: string; categorySlug: string; brandSlug: string; variants?: Array<{ _id: unknown }> }>();
		if (!current) {
			return notFound("Product not found");
		}
		// Grades and attributes are per-category: moving a product with variants
		// would leave every variant pointing at grades/options that don't exist
		// in the new category.
		if (typeof update.categorySlug === "string" && update.categorySlug !== current.categorySlug && (current.variants?.length ?? 0) > 0) {
			return conflict("This product has variants built on its current category's grades and attributes. Remove its variants before changing the category.");
		}
		const categorySlug = typeof update.categorySlug === "string" ? update.categorySlug : current.categorySlug;
		const brandSlug = typeof update.brandSlug === "string" ? update.brandSlug : current.brandSlug;
		const [categoryExists, brandExists] = await Promise.all([Category.exists({ slug: categorySlug }), Brand.exists({ slug: brandSlug, categorySlugs: categorySlug })]);
		if (!categoryExists) {
			return badRequest(`Category '${categorySlug}' does not exist.`);
		}
		if (!brandExists) {
			return badRequest(`Brand '${brandSlug}' is not linked to this category.`);
		}

		const doc = await Product.findByIdAndUpdate(id, { $set: update }, { returnDocument: "after", runValidators: true }).lean<ProductLean>();
		if (!doc) {
			return notFound("Product not found");
		}
		// Keep the old URL alive as a 308 → new URL (storefront PDP lookup falls back to `previousSlugs`).
		await recordProductSlugChange(id, current.slug, doc.slug);
		scheduleIndexNow(productIndexNowPaths({ slug: doc.slug, categorySlug: doc.categorySlug, previousSlug: current.slug, previousCategorySlug: current.categorySlug }));

		const brand = await Brand.findOne({
			slug: doc.brandSlug,
			categorySlugs: doc.categorySlug,
		}).lean<BrandLean>();

		const storeSettings = await getStoreSettings();
		const storeName = storeSettings.siteName?.trim() || STORE_SETTING_DEFAULTS.siteName;
		const score = calculateProductSeoScore(doc.name, brand?.name || "", doc.seo, doc.images && doc.images.length > 0, storeName);

		if (doc.seo?.score !== score) {
			await Product.updateOne({ _id: doc._id }, { $set: { "seo.score": score } });
			if (doc.seo) doc.seo.score = score;
			else doc.seo = { score };
		}

		await recordActivity({
			actor,
			action: update.isArchived === true ? "archived" : "updated",
			resourceType: "product",
			resourceId: id,
			resourceLabel: doc.name,
		});
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
		const isSeoOnlyUpdate = Object.keys(update).length === 1 && "seo" in update;
		if (!isSeoOnlyUpdate) {
			await regenerateProductSeo(id);
			await syncIntentSurfacesForProduct(id);
			const refreshed = await Product.findById(id).lean<ProductLean>();
			if (refreshed) {
				const brandAfter = await Brand.findOne({
					slug: refreshed.brandSlug,
					categorySlugs: refreshed.categorySlug,
				}).lean<BrandLean>();
				return ok(toProductResponse(refreshed, brandAfter ?? undefined));
			}
		}
		return ok(toProductResponse(doc, brand ?? undefined));
	} catch (error) {
		return handleMongoError(error);
	}
}

export async function DELETE(_request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("product_delete");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	await connectDB();
	// Hard delete is dangerous if any order references this product — order
	// history would render with broken links. Force admins to archive instead.
	const orderCount = await Order.countDocuments({ "items.productId": id });
	if (orderCount > 0) {
		return conflict(`Cannot delete a product referenced by ${orderCount} order${orderCount === 1 ? "" : "s"}. Archive it instead.`);
	}

	try {
		const doc = await Product.findByIdAndDelete(id).lean<ProductLean>();
		if (!doc) {
			return notFound("Product not found");
		}

		await recordActivity({
			actor,
			action: "deleted",
			resourceType: "product",
			resourceId: id,
			resourceLabel: doc.name,
		});
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
		return noContent();
	} catch (error) {
		return handleMongoError(error);
	}
}
