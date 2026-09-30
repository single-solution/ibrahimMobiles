import { requireSession } from "@/lib/api/requireSession";
import { badRequest, conflict, isValidId, notFound, ok, parseBody } from "@store/shared";
import { after } from "next/server";

import { Brand, connectDB, dispatchStockAlertsForProduct, handleMongoError, Product, snapshotVariantCommerce } from "@store/db";

import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { productIndexNowPaths, scheduleIndexNow } from "@/lib/seo/seoUrlHistory";
import { recordActivity } from "@/lib/services/activityLog";
import { findDuplicateVariantError, validateVariant, loadVariantValidationContext, type VariantInput } from "@/lib/api/variantValidation";
import { toProductResponse, type ProductLean } from "@/lib/serializers/product";
import { type BrandLean } from "@/lib/serializers/brand";

interface RouteContext {
	params: Promise<{ id: string; variantId: string }>;
}

export async function PUT(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("product_update");
	if (response) {
		return response;
	}

	const { id, variantId } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid product ID.");
	}
	if (!isValidId(variantId)) {
		return badRequest("Invalid variant ID.");
	}

	const body = await parseBody<VariantInput & { expectedQuantity?: unknown }>(request);
	if (body instanceof Response) {
		return body;
	}

	await connectDB();
	const context = await loadVariantValidationContext(id);
	if (!context) {
		return notFound("Product not found");
	}
	const currentVariant = context.existingVariants.find((variant) => variant.id === variantId);
	if (!currentVariant) {
		return notFound("Product or variant not found");
	}

	const { expectedQuantity, ...variantInput } = body;
	const result = await validateVariant(variantInput, false, context);
	if (!result.ok) {
		return badRequest(result.error);
	}

	if ("gradeSlug" in result.value || "attributes" in result.value) {
		const duplicateError = findDuplicateVariantError(
			context.existingVariants,
			{
				gradeSlug: String(result.value.gradeSlug ?? currentVariant.gradeSlug),
				attributes: (result.value.attributes as Record<string, string | string[]> | undefined) ?? currentVariant.attributes,
			},
			variantId,
		);
		if (duplicateError) {
			return conflict(duplicateError);
		}
	}

	// Quantity is written as an absolute value, so guard it against concurrent
	// checkout decrements: the write only applies while the stored quantity is
	// still what the editor loaded (`expectedQuantity`).
	let quantityGuard: number | null = null;
	if ("quantity" in result.value && expectedQuantity !== undefined) {
		const expected = Number(expectedQuantity);
		if (!Number.isInteger(expected) || expected < 0) {
			return badRequest("expectedQuantity must be a non-negative integer.");
		}
		quantityGuard = expected;
	}

	const set: Record<string, unknown> = {};
	const unset: Record<string, ""> = {};
	for (const [key, value] of Object.entries(result.value)) {
		set[`variants.$.${key}`] = value;
	}
	// Units added → stamp the restock time (drives the stock-age report).
	if (typeof result.value.quantity === "number" && result.value.quantity > currentVariant.quantity) {
		set["variants.$.restockedAt"] = new Date();
	}
	if (body.attributes !== undefined && !("attributeDisplay" in result.value)) {
		unset["variants.$.attributeDisplay"] = "";
	}

	if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
		return badRequest("No fields to update.");
	}

	// Back-in-stock / price-drop alerts need the pre-write price + stock.
	const touchesCommerce = "priceRupees" in result.value || "quantity" in result.value || "forceOutOfStock" in result.value;
	const commerceBefore = touchesCommerce
		? snapshotVariantCommerce(
				(
					await Product.findById(id)
						.select({ "variants._id": 1, "variants.priceRupees": 1, "variants.quantity": 1, "variants.forceOutOfStock": 1 })
						.lean<{ variants?: Array<{ _id: unknown; priceRupees?: number; quantity?: number; forceOutOfStock?: boolean }> }>()
				)?.variants,
			)
		: null;

	try {
		const updated = await Product.findOneAndUpdate(
			quantityGuard === null ? { _id: id, "variants._id": variantId } : { _id: id, variants: { $elemMatch: { _id: variantId, quantity: quantityGuard } } },
			{
				...(Object.keys(set).length > 0 ? { $set: set } : {}),
				...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
			},
			{ returnDocument: "after", runValidators: true },
		).lean<ProductLean>();
		if (!updated) {
			if (quantityGuard !== null) {
				const stillExists = await Product.exists({ _id: id, "variants._id": variantId });
				if (stillExists) {
					return conflict("Stock for this variant changed while you were editing (an order may have just been placed). Reload the product and re-enter the quantity.");
				}
			}
			return notFound("Product or variant not found");
		}

		const brand = await Brand.findOne({
			slug: updated.brandSlug,
			categorySlugs: updated.categorySlug,
		}).lean<BrandLean>();
		await recordActivity({
			actor,
			action: "updated",
			resourceType: "product",
			resourceId: id,
			resourceLabel: updated.name,
			detail: `Variant ${variantId} updated`,
		});
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
		if (commerceBefore) {
			after(() => dispatchStockAlertsForProduct(id, commerceBefore));
		}
		if (updated) scheduleIndexNow(productIndexNowPaths({ slug: updated.slug, categorySlug: updated.categorySlug }));
		return ok(toProductResponse(updated, brand ?? undefined));
	} catch (error) {
		return handleMongoError(error);
	}
}

export async function DELETE(_request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("product_update");
	if (response) {
		return response;
	}

	const { id, variantId } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid product ID.");
	}
	if (!isValidId(variantId)) {
		return badRequest("Invalid variant ID.");
	}

	await connectDB();
	try {
		const updated = await Product.findByIdAndUpdate(id, { $pull: { variants: { _id: variantId } } }, { returnDocument: "after" }).lean<ProductLean>();
		if (!updated) {
			return notFound("Product not found");
		}

		const brand = await Brand.findOne({
			slug: updated.brandSlug,
			categorySlugs: updated.categorySlug,
		}).lean<BrandLean>();
		await recordActivity({
			actor,
			action: "updated",
			resourceType: "product",
			resourceId: id,
			resourceLabel: updated.name,
			detail: `Variant ${variantId} removed`,
		});
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
		if (updated) scheduleIndexNow(productIndexNowPaths({ slug: updated.slug, categorySlug: updated.categorySlug }));
		return ok(toProductResponse(updated, brand ?? undefined));
	} catch (error) {
		return handleMongoError(error);
	}
}
