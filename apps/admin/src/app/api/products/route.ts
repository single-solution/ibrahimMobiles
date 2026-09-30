import { requireSession } from "@/lib/api/requireSession";
import { readListOptions, type ListResponse } from "@/lib/api/listOptions";
import { PRODUCT_FIELD_LIMITS } from "@/lib/api/fieldLimits";
import { badRequest, calculateProductSeoScore, created, isValidationError, ok, parseBody, slugify, STORE_SETTING_DEFAULTS, validateString, type StoredImage } from "@store/shared";

import { Brand, Category, connectDB, getStoreSettings, handleMongoError, Product } from "@store/db";

import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { recordActivity } from "@/lib/services/activityLog";

import { brandLookupKey, summariseProduct, toProductResponse, type ProductLean } from "@/lib/serializers/product";
import { type BrandLean } from "@/lib/serializers/brand";
import type { AdminProductSummary } from "@/types/models";
import { validateVariantsBatch, type VariantInput } from "@/lib/api/variantValidation";
import { loadProductListPage, parseCsvParam, type ProductListParams } from "@/lib/server/productListQuery";
import { validateProductImages } from "@/lib/api/productImagesValidation";
import { parseSeoPayload } from "@/lib/api/seoPayload";
import { regenerateProductSeo } from "@/lib/seo/regenerateProductSeo";
import { syncIntentSurfacesForProduct } from "@/lib/seo/syncIntentSurfacesForProduct";
import { productIndexNowPaths, scheduleIndexNow } from "@/lib/seo/seoUrlHistory";

export async function GET(request: Request) {
	const { response } = await requireSession("product_view");
	if (response) {
		return response;
	}

	try {
		const { page, limit, search } = readListOptions(request);
		const url = new URL(request.url);
		const includeArchived = url.searchParams.get("includeArchived") === "true";
		const listParams: ProductListParams = {
			category: url.searchParams.get("category") ?? undefined,
			// `q` is the workspace's URL param; `query` is the shared list option.
			search: search || (url.searchParams.get("q") ?? "").trim(),
			brands: parseCsvParam(url.searchParams.get("brand")),
			grades: parseCsvParam(url.searchParams.get("grade")),
			stock: url.searchParams.get("stock") ?? undefined,
			status: url.searchParams.get("status") ?? undefined,
			featured: url.searchParams.get("featured") ?? undefined,
			photos: url.searchParams.get("photos") ?? undefined,
			page,
			limit,
		};

		if (includeArchived) {
			// Legacy callers (offer product pickers) that want archived rows too.
			await connectDB();
			const [docs, total, brandDocs, storeSettings] = await Promise.all([
				Product.find(listParams.category ? { categorySlug: listParams.category } : {})
					.sort({ createdAt: -1 })
					.skip((page - 1) * limit)
					.limit(limit)
					.lean<ProductLean[]>(),
				Product.countDocuments(listParams.category ? { categorySlug: listParams.category } : {}),
				Brand.find().lean<BrandLean[]>(),
				getStoreSettings(),
			]);
			const brandsByCategoryAndSlug = new Map(brandDocs.flatMap((brand) => brand.categorySlugs.map((categorySlug) => [brandLookupKey(categorySlug, brand.slug), brand] as const)));
			const storeName = storeSettings.siteName?.trim() || STORE_SETTING_DEFAULTS.siteName;
			const payload: ListResponse<AdminProductSummary> = { items: docs.map((doc) => summariseProduct(doc, brandsByCategoryAndSlug, storeName)), total, page, limit };
			return ok(payload);
		}

		// Scroll pages reuse the SSR seed's facets, so skip recomputing them.
		const { items, total } = await loadProductListPage(listParams, { withFacets: false });
		const payload: ListResponse<AdminProductSummary> = { items, total, page, limit };
		return ok(payload);
	} catch (error) {
		return handleMongoError(error);
	}
}

interface ProductCreateInput {
	name?: unknown;
	slug?: unknown;
	brandSlug?: unknown;
	categorySlug?: unknown;
	isFeatured?: unknown;
	isActive?: unknown;
	variants?: unknown;
	images?: unknown;
	seo?: unknown;
}

export async function POST(request: Request) {
	const { actor, response } = await requireSession("product_create");
	if (response) {
		return response;
	}

	const body = await parseBody<ProductCreateInput>(request);
	if (body instanceof Response) {
		return body;
	}

	const nameResult = validateString(body.name, {
		label: "Name",
		max: PRODUCT_FIELD_LIMITS.name,
	});
	if (isValidationError(nameResult)) {
		return badRequest(nameResult.error);
	}

	if (typeof body.brandSlug !== "string" || body.brandSlug.length === 0) {
		return badRequest("brandSlug is required.");
	}
	if (typeof body.categorySlug !== "string" || body.categorySlug.length === 0) {
		return badRequest("categorySlug is required.");
	}
	const brandSlug = slugify(body.brandSlug, 64);
	const categorySlug = slugify(body.categorySlug, 64);

	const slug = typeof body.slug === "string" && body.slug.trim().length > 0 ? slugify(body.slug, PRODUCT_FIELD_LIMITS.slug) : slugify(nameResult, PRODUCT_FIELD_LIMITS.slug);
	if (slug.length === 0) {
		return badRequest("Slug could not be derived from name.");
	}

	await connectDB();
	try {
		const [brandExists, categoryExists] = await Promise.all([Brand.exists({ slug: brandSlug, categorySlugs: categorySlug }), Category.exists({ slug: categorySlug })]);
		if (!brandExists) return badRequest(`Brand '${brandSlug}' is not linked to this category.`);
		if (!categoryExists) return badRequest(`Category '${categorySlug}' not found.`);

		// Optional variants — the new `/products/new` flow posts everything in
		// a single request. Each entry is validated against the category's
		// grade + attribute catalog before insertion.
		const variantPayload: Record<string, unknown>[] = [];
		if (Array.isArray(body.variants)) {
			const batch = await validateVariantsBatch(body.variants as VariantInput[], true, { categorySlug, brandSlug });
			if (!batch.ok) {
				return badRequest(batch.error);
			}
			variantPayload.push(...batch.values);
		}

		// A product must carry at least one photo as soon as any variant is
		// attached — empty shells (Step 1 of the wizard) are allowed to skip.
		let images: StoredImage[] = [];
		const requiresImages = variantPayload.length > 0;
		const imagesResult = validateProductImages(body.images, {
			required: requiresImages,
		});
		if (!imagesResult.ok) {
			return badRequest(imagesResult.error);
		}
		images = imagesResult.value;

		let seo: Record<string, unknown> | undefined;
		if (body.seo !== undefined) {
			const parsed = parseSeoPayload(body.seo);
			if ("response" in parsed) {
				return parsed.response;
			}
			if ("seo" in parsed) {
				seo = parsed.seo as Record<string, unknown>;
			}
		}

		const storeSettings = await getStoreSettings();
		const storeName = storeSettings.siteName?.trim() || STORE_SETTING_DEFAULTS.siteName;
		const brand = await Brand.findOne({
			slug: brandSlug,
			categorySlugs: categorySlug,
		}).lean<BrandLean>();

		const score = calculateProductSeoScore(nameResult, brand?.name || "", seo, images.length > 0, storeName);

		if (!seo) seo = {};
		seo.score = score;

		const doc = await Product.create({
			slug,
			name: nameResult,
			brandSlug,
			categorySlug,
			isFeatured: body.isFeatured === true,
			isActive: body.isActive !== false,
			isArchived: false,
			images,
			variants: variantPayload,
			...(seo ? { seo } : {}),
		});

		await recordActivity({
			actor,
			action: "created",
			resourceType: "product",
			resourceId: doc._id.toString(),
			resourceLabel: doc.name,
		});
		// New product is now visible to customers — flush both the admin
		// dashboard cache (so models-listed / unitsInStock updates) and the
		// storefront cache (so listings reflect the new SKU immediately).
		bustAdminCaches([STOREFRONT_TAGS.catalog]);

		const createdId = doc._id.toString();
		scheduleIndexNow(productIndexNowPaths({ slug: doc.slug, categorySlug: doc.categorySlug }));
		await regenerateProductSeo(createdId);
		await syncIntentSurfacesForProduct(createdId);
		const refreshed = await Product.findById(createdId).lean<ProductLean>();

		return created(toProductResponse((refreshed ?? doc.toObject()) as ProductLean, brand ?? undefined));
	} catch (error) {
		return handleMongoError(error);
	}
}
