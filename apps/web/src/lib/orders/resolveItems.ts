/**
 * Resolve validated cart lines against live catalog rows (loaded by the
 * caller). Returns a customer-facing conflict message when a line can't be
 * placed as-is.
 */

import type { ProductAttributes, VariantAttributes } from "@store/db";
import { isVariantInStock } from "@store/shared";
import type { Types } from "mongoose";

import { findVariantOnProduct } from "@/lib/cart/reconcileCartLines";
import type { ResolvedItem } from "@/lib/orders/pricing";
import type { ValidatedLine } from "@/lib/orders/validation";

export type CatalogProduct = ProductAttributes & { _id: Types.ObjectId };

export function resolveOrderItems(lines: ValidatedLine[], productMap: Map<string, CatalogProduct>): ResolvedItem[] | { conflict: string } {
	const resolvedItems: ResolvedItem[] = [];
	for (const line of lines) {
		const product = productMap.get(line.productId);
		if (!product) {
			return { conflict: "One or more products in your cart are no longer available. Remove them and add fresh items from the shop." };
		}
		const variant =
			product.variants.find((candidate) => candidate._id?.toString() === line.variantId) ??
			findVariantOnProduct(product, {
				variantId: line.variantId,
				gradeSlug: line.gradeSlug,
				attributes: line.attributes,
			});
		if (!variant) {
			return {
				conflict: `${product.name} in your cart is out of date. Remove it from your cart, open the product page again, and add it back before placing your order.`,
			};
		}
		if (
			!isVariantInStock({
				quantity: variant.quantity,
				forceOutOfStock: variant.forceOutOfStock === true,
			})
		) {
			return { conflict: `${product.name} is sold out.` };
		}
		if (variant.quantity < line.quantity) {
			return { conflict: `${product.name} has only ${variant.quantity} in stock.` };
		}
		// `lean()` subdocs carry `_id` from the same query as the parent — the
		// cast is structurally a no-op.
		resolvedItems.push({
			productDoc: product,
			variant: variant as VariantAttributes & { _id: Types.ObjectId },
			quantity: line.quantity,
			appliedOfferId: line.appliedOfferId,
			appliedOfferLockedAt: line.appliedOfferLockedAt,
		});
	}
	return resolvedItems;
}
