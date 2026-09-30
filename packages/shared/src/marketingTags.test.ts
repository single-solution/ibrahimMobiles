import { describe, expect, it } from "vitest";

import { hasAnyMarketingTag, marketingTagNames, resolveMarketingTagIds } from "./marketingTags";

describe("resolveMarketingTagIds", () => {
	it("keeps valid ids (normalising case) and drops malformed ones", () => {
		const ids = resolveMarketingTagIds({ metaPixelId: " 123456789 ", googleAnalyticsId: "g-abc123", googleTagManagerId: "GTM-bad id", tiktokPixelId: "" });
		expect(ids).toEqual({ meta: "123456789", ga4: "G-ABC123", gtm: "", tiktok: "" });
		expect(hasAnyMarketingTag(ids)).toBe(true);
		expect(marketingTagNames(ids)).toEqual(["Google Analytics 4", "the Meta (Facebook) Pixel"]);
	});

	it("reports nothing configured", () => {
		const ids = resolveMarketingTagIds({});
		expect(hasAnyMarketingTag(ids)).toBe(false);
		expect(marketingTagNames(ids)).toEqual([]);
	});
});
