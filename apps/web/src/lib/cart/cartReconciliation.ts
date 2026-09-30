import { formatPrice } from "@store/shared";

import { dropCartOfferLocks, getCartSnapshot, remapCartLine, removeCartItem } from "@/lib/cart/store";
import type { CartItem } from "@/lib/cart/types";

export interface CartReconcileResponseLine {
	id: string;
	status: "ok" | "remapped" | "unavailable";
	variantId?: string;
	unitPriceRupees?: number;
	maxQuantity?: number;
	productName?: string;
	message?: string;
}

type ReconcileListener = () => void;

let activeReconcile: Promise<boolean> | null = null;
let isReconciling = false;
const reconcileListeners = new Set<ReconcileListener>();

function setReconciling(next: boolean) {
	isReconciling = next;
	for (const listener of reconcileListeners) {
		listener();
	}
}

export function subscribeCartReconciliation(listener: ReconcileListener): () => void {
	reconcileListeners.add(listener);
	return () => {
		reconcileListeners.delete(listener);
	};
}

export function getCartReconciliationSnapshot(): boolean {
	return isReconciling;
}

function toReconcilePayload(items: CartItem[]) {
	return items.map((line) => ({
		id: line.id,
		productId: line.productId,
		variantId: line.variantId,
		gradeSlug: line.gradeSlug ?? "",
		attributes: line.attributes ?? {},
	}));
}

function applyReconcileResults(lines: CartReconcileResponseLine[], toast?: (message: string, options?: { tone?: "info" | "success" }) => void) {
	for (const result of lines) {
		if (result.status === "unavailable") {
			removeCartItem(result.id);
			toast?.(result.message ?? `${result.productName ?? "An item"} was removed from your cart.`, { tone: "info" });
			continue;
		}

		if (!result.variantId || typeof result.unitPriceRupees !== "number") {
			continue;
		}

		const currentLine = getCartSnapshot().items.find((line) => line.id === result.id);
		if (!currentLine) {
			continue;
		}

		const priceChanged = currentLine.unitPriceRupees !== result.unitPriceRupees;
		const stockCapChanged = typeof result.maxQuantity === "number" && currentLine.maxQuantity !== result.maxQuantity;
		const idChanged = currentLine.variantId !== result.variantId;

		if (idChanged) {
			remapCartLine(result.id, {
				variantId: result.variantId,
				unitPriceRupees: result.unitPriceRupees,
				maxQuantity: result.maxQuantity,
			});
			if (result.message) {
				toast?.(result.message, { tone: "info" });
			}
			continue;
		}

		if (priceChanged || stockCapChanged) {
			remapCartLine(result.id, {
				variantId: result.variantId,
				unitPriceRupees: result.unitPriceRupees,
				maxQuantity: result.maxQuantity,
			});
			if (priceChanged) {
				toast?.(`${result.productName ?? currentLine.productName} is now ${formatPrice(result.unitPriceRupees)} in your cart.`, { tone: "info" });
			}
		}
	}
}

async function fetchReconcile(items: CartItem[]): Promise<CartReconcileResponseLine[]> {
	if (items.length === 0) {
		return [];
	}

	const response = await fetch("/api/cart/reconcile", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ items: toReconcilePayload(items) }),
	});

	if (!response.ok) {
		throw new Error("Cart could not be refreshed.");
	}

	const data = (await response.json()) as { lines?: CartReconcileResponseLine[] };
	return data.lines ?? [];
}

/** Max ids `/api/offers/resolve` accepts per request (matches the cart line cap). */
const MAX_RESOLVE_OFFER_IDS = 20;

/**
 * Drop catalog-deal locks whose offer has ended, been disabled or hit its
 * usage limit — otherwise the cart keeps showing a price checkout won't honor.
 * A failed lookup leaves locks untouched (the server ignores stale ones anyway).
 */
async function dropStaleOfferLocks(toast?: (message: string, options?: { tone?: "info" | "success" }) => void) {
	const lockedIds = [
		...new Set(
			getCartSnapshot()
				.items.map((line) => line.appliedOffer?.id ?? line.appliedOfferId)
				.filter((offerId): offerId is string => typeof offerId === "string" && offerId.length > 0),
		),
	].slice(0, MAX_RESOLVE_OFFER_IDS);
	if (lockedIds.length === 0) {
		return;
	}

	try {
		const response = await fetch(`/api/offers/resolve?ids=${encodeURIComponent(lockedIds.join(","))}`);
		if (!response.ok) {
			return;
		}
		const offers = (await response.json()) as Array<{ id?: string }>;
		const liveIds = new Set(offers.map((offer) => offer.id).filter((offerId): offerId is string => typeof offerId === "string"));
		const staleIds = new Set(lockedIds.filter((offerId) => !liveIds.has(offerId)));
		const changedLines = dropCartOfferLocks(staleIds);
		for (const productName of changedLines) {
			toast?.(`The deal on ${productName} has ended — it's now at the regular price.`, { tone: "info" });
		}
	} catch {
		// Non-fatal — checkout re-validates offers server-side.
	}
}

/**
 * Sync cart lines with live catalog (deduped — concurrent callers share one request).
 * @returns `true` when reconciliation succeeded; `false` on network/API failure.
 */
export async function reconcileCartWithCatalog(toast?: (message: string, options?: { tone?: "info" | "success" }) => void): Promise<boolean> {
	if (activeReconcile) {
		return activeReconcile;
	}

	const items = getCartSnapshot().items;
	if (items.length === 0) {
		return true;
	}

	activeReconcile = (async () => {
		setReconciling(true);
		try {
			const lines = await fetchReconcile(items);
			applyReconcileResults(lines, toast);
			await dropStaleOfferLocks(toast);
			return true;
		} catch {
			toast?.("Could not refresh your cart. Try again before checkout.", { tone: "info" });
			return false;
		} finally {
			setReconciling(false);
			activeReconcile = null;
		}
	})();

	return activeReconcile;
}
