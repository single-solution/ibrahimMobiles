"use client";

import { useEffect } from "react";

import { pendingPurchaseKey, purchaseGuardKey, type ConversionItem } from "@store/shared";

import { trackConversion } from "@/lib/analytics/conversions";

/** Fires `Search` once per query render. */
export function SearchConversionBeacon({ query }: { query: string }) {
	useEffect(() => {
		if (query.trim()) trackConversion({ name: "search", searchQuery: query });
	}, [query]);
	return null;
}

interface PendingPurchase {
	items: ConversionItem[];
}

/** Stash a just-placed order's lines (the cart is cleared before the success page renders). */
export function stashPendingPurchase(orderNumber: string, items: ConversionItem[]): void {
	try {
		sessionStorage.setItem(pendingPurchaseKey(orderNumber), JSON.stringify({ items } satisfies PendingPurchase));
	} catch {
		// Storage blocked — Purchase still fires with the order value only.
	}
}

/**
 * Fires `Purchase` once per order per browser session (sessionStorage
 * guard), so a refresh or back-navigation to the success page never
 * double-counts revenue.
 */
export function PurchaseConversionBeacon({ orderNumber, totalRupees }: { orderNumber: string; totalRupees: number }) {
	useEffect(() => {
		try {
			const guard = purchaseGuardKey(orderNumber);
			if (sessionStorage.getItem(guard)) return;
			sessionStorage.setItem(guard, "1");
			const pendingRaw = sessionStorage.getItem(pendingPurchaseKey(orderNumber));
			sessionStorage.removeItem(pendingPurchaseKey(orderNumber));
			const pending = pendingRaw ? (JSON.parse(pendingRaw) as PendingPurchase) : null;
			trackConversion({ name: "purchase", orderNumber, value: totalRupees, items: Array.isArray(pending?.items) ? pending.items : [] });
		} catch {
			// Storage blocked: skip rather than risk counting the order on every refresh.
		}
	}, [orderNumber, totalRupees]);
	return null;
}
