import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { productIndexNowPaths, scheduleIndexNow } from "@/lib/seo/seoUrlHistory";
import { recordActivity } from "@/lib/services/activityLog";
import { type BrandLean } from "@/lib/serializers/brand";
import { toProductResponse, type ProductLean } from "@/lib/serializers/product";
import { after } from "next/server";

import { Brand, connectDB, dispatchStockAlertsForProduct, handleMongoError, Product, snapshotVariantCommerce } from "@store/db";
import { badRequest, conflict, isValidId, notFound, ok, parseBody } from "@store/shared";

interface RouteContext {
	params: Promise<{ id: string }>;
}

interface StockBody {
	inStock?: unknown;
}

export async function PUT(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("product_update");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid product ID.");
	}

	const body = await parseBody<StockBody>(request);
	if (body instanceof Response) {
		return body;
	}

	if (typeof body.inStock !== "boolean") {
		return badRequest("inStock must be a boolean.");
	}

	await connectDB();

	try {
		const current = await Product.findById(id).select({ variants: 1 }).lean<Pick<ProductLean, "variants">>();
		if (!current) {
			return notFound("Product not found");
		}

		const variants = current.variants ?? [];
		if (variants.length === 0) {
			return badRequest("Add at least one variant before changing stock.");
		}
		if (body.inStock && variants.every((variant) => (variant.quantity ?? 0) <= 0)) {
			return conflict("Every variant has 0 units. Set a quantity on at least one variant to put it back on sale.");
		}

		// Toggle the sell switch only — never rewrite `quantity`. Absolute
		// quantity writes here used to overwrite concurrent checkout decrements
		// ("sold out" wiped counts, "in stock" invented a unit).
		const lean = await Product.findByIdAndUpdate(id, { $set: { "variants.$[].forceOutOfStock": !body.inStock } }, { returnDocument: "after" }).lean<ProductLean>();
		if (!lean) {
			return notFound("Product not found");
		}

		const brand = await Brand.findOne({
			slug: lean.brandSlug,
			categorySlugs: lean.categorySlug,
		}).lean<BrandLean>();

		await recordActivity({
			actor,
			action: "updated",
			resourceType: "product",
			resourceId: id,
			resourceLabel: lean.name,
			detail: body.inStock ? "Marked in stock" : "Marked sold out",
		});
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
		if (body.inStock) {
			// Back on sale → send pending back-in-stock alerts (best-effort, after the response).
			const commerceBefore = snapshotVariantCommerce(variants);
			after(() => dispatchStockAlertsForProduct(id, commerceBefore));
		}
		if (lean) scheduleIndexNow(productIndexNowPaths({ slug: lean.slug, categorySlug: lean.categorySlug }));

		return ok(toProductResponse(lean, brand ?? undefined));
	} catch (error) {
		return handleMongoError(error);
	}
}
