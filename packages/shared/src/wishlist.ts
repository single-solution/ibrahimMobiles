/**
 * Wishlist — product-level saved items. Signed-in customers store it on
 * `Customer.wishlist`; guests keep it in `localStorage` and it merges into
 * the account on sign-in. Pure helpers, client-safe.
 */

export const WISHLIST_MAX_ITEMS = 100;
export const WISHLIST_STORAGE_KEY = "wishlist:v1";

export interface WishlistEntry {
	productId: string;
	/** ISO timestamp. */
	addedAt: string;
}

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

export function isWishlistProductId(value: unknown): value is string {
	return typeof value === "string" && OBJECT_ID_PATTERN.test(value);
}

/** Drop invalid / duplicate ids (first occurrence wins) and cap to the newest `max`. */
export function normalizeWishlist(entries: readonly Partial<WishlistEntry>[] | null | undefined, max: number = WISHLIST_MAX_ITEMS): WishlistEntry[] {
	const seen = new Set<string>();
	const out: WishlistEntry[] = [];
	for (const entry of entries ?? []) {
		const productId = entry?.productId;
		if (!isWishlistProductId(productId) || seen.has(productId.toLowerCase())) continue;
		seen.add(productId.toLowerCase());
		const addedAt = typeof entry?.addedAt === "string" && !Number.isNaN(Date.parse(entry.addedAt)) ? entry.addedAt : new Date(0).toISOString();
		out.push({ productId: productId.toLowerCase(), addedAt });
	}
	out.sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
	return out.slice(0, max);
}

/** Union of an account list and a guest list, newest first, capped. */
export function mergeWishlists(account: readonly Partial<WishlistEntry>[], guest: readonly Partial<WishlistEntry>[], max: number = WISHLIST_MAX_ITEMS): WishlistEntry[] {
	return normalizeWishlist([...account, ...guest], max);
}

/** Add or remove one product; adding past the cap evicts the oldest. */
export function toggleWishlistEntry(
	entries: readonly WishlistEntry[],
	productId: string,
	now: Date = new Date(),
	max: number = WISHLIST_MAX_ITEMS,
): { entries: WishlistEntry[]; isSaved: boolean } {
	const id = productId.toLowerCase();
	if (entries.some((entry) => entry.productId === id)) {
		return { entries: entries.filter((entry) => entry.productId !== id), isSaved: false };
	}
	return { entries: normalizeWishlist([{ productId: id, addedAt: now.toISOString() }, ...entries], max), isSaved: true };
}
