import { describe, expect, it } from "vitest";

import { mergeWishlists, normalizeWishlist, toggleWishlistEntry } from "./wishlist";

const A = "a".repeat(24);
const B = "b".repeat(24);
const C = "c".repeat(24);

describe("normalizeWishlist", () => {
	it("drops invalid and duplicate ids, sorts newest first, caps", () => {
		const list = normalizeWishlist(
			[
				{ productId: A, addedAt: "2026-01-01T00:00:00.000Z" },
				{ productId: "nope", addedAt: "2026-01-02T00:00:00.000Z" },
				{ productId: A.toUpperCase(), addedAt: "2026-03-01T00:00:00.000Z" },
				{ productId: B, addedAt: "2026-02-01T00:00:00.000Z" },
			],
			5,
		);
		expect(list.map((entry) => entry.productId)).toEqual([B, A]);
		expect(
			normalizeWishlist(
				[
					{ productId: A, addedAt: "x" },
					{ productId: B, addedAt: "2026-01-01T00:00:00.000Z" },
				],
				1,
			),
		).toHaveLength(1);
	});
});

describe("mergeWishlists", () => {
	it("unions account and guest lists without duplicates", () => {
		const merged = mergeWishlists(
			[{ productId: A, addedAt: "2026-01-01T00:00:00.000Z" }],
			[
				{ productId: A, addedAt: "2026-05-01T00:00:00.000Z" },
				{ productId: C, addedAt: "2026-04-01T00:00:00.000Z" },
			],
		);
		expect(merged.map((entry) => entry.productId)).toEqual([C, A]);
	});
});

describe("toggleWishlistEntry", () => {
	it("adds then removes, evicting the oldest past the cap", () => {
		const now = new Date("2026-06-01T00:00:00.000Z");
		const added = toggleWishlistEntry([{ productId: A, addedAt: "2026-01-01T00:00:00.000Z" }], B, now, 1);
		expect(added).toEqual({ entries: [{ productId: B, addedAt: now.toISOString() }], isSaved: true });
		expect(toggleWishlistEntry(added.entries, B.toUpperCase(), now).isSaved).toBe(false);
	});
});
