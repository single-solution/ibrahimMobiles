/**
 * Post-response notifications for order placement. Scheduled with `after()`
 * so staff / customer alerts never delay (or fail) the checkout response.
 */

import { revalidateTag } from "next/cache";
import { after } from "next/server";

import { fireOrderEventNotifications, Product, type OrderDoc, type OrderStatus } from "@store/db";
import { logger } from "@store/shared";

export function scheduleOrderPlacedNotifications(order: OrderDoc, status: OrderStatus): void {
	const orderNumber = order.orderNumber;
	after(() =>
		fireOrderEventNotifications({
			event: "placed",
			order,
			nextStatus: status,
		}).catch((error: unknown) => {
			logger.warn({ error, orderNumber }, "Order notifications failed");
		}),
	);
}

/**
 * Listing pages are cached for an hour, so a variant that just sold its last
 * unit would keep showing "in stock". After the response, check the ordered
 * variants and expire the catalog cache only when one of them hit zero.
 */
export function scheduleSoldOutCatalogRefresh(order: OrderDoc): void {
	const variantIds = order.items.map((item) => item.variantId);
	after(async () => {
		try {
			const soldOut = await Product.exists({
				variants: { $elemMatch: { _id: { $in: variantIds }, quantity: { $lte: 0 } } },
			});
			if (soldOut) {
				revalidateTag("catalog", { expire: 0 });
			}
		} catch (error: unknown) {
			logger.warn({ error, orderNumber: order.orderNumber }, "Sold-out catalog refresh failed");
		}
	});
}
