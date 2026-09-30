import { describe, expect, it } from "vitest";

import { buildOrderItemSnapshot, gradeLabelKey } from "./itemSnapshot";

const IMAGE = {
	variants: { thumb: "https://cdn.example/t.webp", card: "https://cdn.example/c.webp", detail: "https://cdn.example/d.webp", full: "https://cdn.example/f.webp" },
	blurDataURL: "data:image/webp;base64,AAAA",
	width: 800,
	height: 800,
	alt: "Phone",
};

describe("buildOrderItemSnapshot", () => {
	it("copies warranty, grade label, thumb and slugs", () => {
		const snapshot = buildOrderItemSnapshot(
			{ productDoc: { slug: "iphone-13", categorySlug: "phones", images: [IMAGE] }, variant: { gradeSlug: "like-new", warrantyDays: 90 } },
			new Map([[gradeLabelKey("phones", "like-new"), "Like New (A+)"]]),
		);
		expect(snapshot).toEqual({
			warrantyDays: 90,
			gradeSlug: "like-new",
			gradeLabel: "Like New (A+)",
			imageUrl: "https://cdn.example/t.webp",
			productSlug: "iphone-13",
			categorySlug: "phones",
		});
	});

	it("records no warranty as 0 and humanises unknown grades", () => {
		const snapshot = buildOrderItemSnapshot({ productDoc: { categorySlug: "chargers" }, variant: { gradeSlug: "open-box" } });
		expect(snapshot.warrantyDays).toBe(0);
		expect(snapshot.gradeLabel).toBe("Open Box");
		expect(snapshot.imageUrl).toBeUndefined();
	});
});
