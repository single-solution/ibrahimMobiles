import { describe, expect, it } from "vitest";

import { slugify } from "./slug";

describe("slugify", () => {
	it("lowercases and hyphenates runs of non-alphanumerics", () => {
		expect(slugify("iPhone 15 Pro Max")).toBe("iphone-15-pro-max");
		expect(slugify("Used  --  Phones!!")).toBe("used-phones");
	});

	it("strips diacritics and edge hyphens", () => {
		expect(slugify("  Café Crème  ")).toBe("cafe-creme");
		expect(slugify("--Hello--")).toBe("hello");
	});

	it("caps length and returns empty for symbol-only input", () => {
		expect(slugify("a".repeat(100))).toHaveLength(64);
		expect(slugify("abcdef", 3)).toBe("abc");
		expect(slugify("!!!")).toBe("");
	});

	it("is idempotent", () => {
		const once = slugify("Galaxy S24 Ultra (Grade A)");
		expect(slugify(once)).toBe(once);
	});
});
