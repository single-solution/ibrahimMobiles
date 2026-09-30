import { describe, expect, it } from "vitest";

import { ratingStars, reviewerDisplayName, reviewRequestUrl, sanitizeReviewText, summarizeRatings, validateReviewInput } from "./reviews";

describe("sanitizeReviewText", () => {
	it("strips tags, control and bidi characters and collapses whitespace", () => {
		expect(sanitizeReviewText("  Great <b>phone</b>‮!!  \r\n\r\n\r\n\r\nWorks   fine <script>x</script> ", 200)).toBe("Great phone!!\n\nWorks fine x");
	});

	it("caps length and ignores non-strings", () => {
		expect(sanitizeReviewText("abcdef", 3)).toBe("abc");
		expect(sanitizeReviewText(42, 10)).toBe("");
	});
});

describe("validateReviewInput", () => {
	it("accepts integer ratings 1–5 with a real body", () => {
		const result = validateReviewInput({ rating: "4", title: "Nice\nphone", body: "Battery lasts all day." });
		expect(result).toEqual({ ok: true, value: { rating: 4, title: "Nice phone", body: "Battery lasts all day." } });
	});

	it("rejects bad ratings and tiny bodies", () => {
		expect(validateReviewInput({ rating: 0, body: "Long enough body" }).ok).toBe(false);
		expect(validateReviewInput({ rating: 4.5, body: "Long enough body" }).ok).toBe(false);
		expect(validateReviewInput({ rating: 5, body: "<b></b>ok" }).ok).toBe(false);
	});
});

describe("summarizeRatings", () => {
	it("averages to one decimal and ignores out-of-range values", () => {
		expect(summarizeRatings([5, 4, 4, 9, 0])).toEqual({ average: 4.3, count: 3 });
		expect(summarizeRatings([])).toEqual({ average: 0, count: 0 });
	});
});

describe("reviewer and links", () => {
	it("never exposes full names", () => {
		expect(reviewerDisplayName("Ayesha Khan")).toBe("Ayesha K.");
		expect(reviewerDisplayName("Bilal")).toBe("Bilal");
		expect(reviewerDisplayName("  ")).toBe("Verified buyer");
	});

	it("builds the review request link for customer messages", () => {
		expect(reviewRequestUrl("https://shop.example/", "IM 1")).toBe("https://shop.example/account/orders/IM%201#reviews");
	});

	it("renders stars", () => {
		expect(ratingStars(3.6)).toBe("★★★★☆");
	});
});
