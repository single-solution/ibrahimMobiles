/**
 * Customer wishlist persistence (`Customer.wishlist`, newest first, capped
 * at `WISHLIST_MAX_ITEMS`). Only public, existing products are stored.
 */

import { Types } from "mongoose";

import { connectDB, Customer, Product } from "@store/db";
import { mergeWishlists, normalizeWishlist, WISHLIST_MAX_ITEMS, type WishlistEntry } from "@store/shared";

interface WishlistLean {
	wishlist?: Array<{ productId: Types.ObjectId; addedAt: Date }>;
}

function toEntries(doc: WishlistLean | null): WishlistEntry[] {
	return normalizeWishlist((doc?.wishlist ?? []).map((entry) => ({ productId: String(entry.productId), addedAt: new Date(entry.addedAt).toISOString() })));
}

function toDocEntries(entries: readonly WishlistEntry[]) {
	return entries.map((entry) => ({ productId: new Types.ObjectId(entry.productId), addedAt: new Date(entry.addedAt) }));
}

async function existingProductIds(ids: readonly string[]): Promise<Set<string>> {
	if (ids.length === 0) return new Set();
	const rows = await Product.find({ _id: { $in: ids }, isArchived: { $ne: true } })
		.select({ _id: 1 })
		.lean<Array<{ _id: Types.ObjectId }>>();
	return new Set(rows.map((row) => String(row._id)));
}

export async function getCustomerWishlist(customerId: string): Promise<WishlistEntry[]> {
	await connectDB();
	return toEntries(await Customer.findById(customerId).select({ wishlist: 1 }).lean<WishlistLean>());
}

/** Merge a guest (localStorage) list into the account list. */
export async function mergeCustomerWishlist(customerId: string, guest: ReadonlyArray<Partial<WishlistEntry>>): Promise<WishlistEntry[]> {
	await connectDB();
	const account = await getCustomerWishlist(customerId);
	const incoming = normalizeWishlist(guest);
	const known = await existingProductIds(incoming.map((entry) => entry.productId));
	const merged = mergeWishlists(
		account,
		incoming.filter((entry) => known.has(entry.productId)),
		WISHLIST_MAX_ITEMS,
	);
	await Customer.updateOne({ _id: customerId }, { $set: { wishlist: toDocEntries(merged) } });
	return merged;
}

/** Add (to the front, evicting the oldest past the cap) or remove one product. */
export async function setCustomerWishlistItem(customerId: string, productId: string, saved: boolean): Promise<WishlistEntry[] | null> {
	await connectDB();
	const productObjectId = new Types.ObjectId(productId);
	await Customer.updateOne({ _id: customerId }, { $pull: { wishlist: { productId: productObjectId } } });
	if (saved) {
		if (!(await existingProductIds([productId])).has(productId)) {
			return null;
		}
		await Customer.updateOne(
			{ _id: customerId },
			{ $push: { wishlist: { $each: [{ productId: productObjectId, addedAt: new Date() }], $position: 0, $slice: WISHLIST_MAX_ITEMS } } },
		);
	}
	return getCustomerWishlist(customerId);
}
