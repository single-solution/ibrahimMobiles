/**
 * Public crawl policy for the storefront.
 *
 *   - `*`: everything except internal/private routes. `/_listing/` and
 *     `/_search` are the internal rewrite targets (the public URLs are
 *     `/<category>?…` and `/?q=`), `/api/` are route handlers, and account /
 *     cart / checkout are private. Internal search result URLs (`?q=`) are
 *     blocked too — Google's guidance for infinite, thin search pages.
 *     Admin-managed `seo.robotsDisallow` paths are added on top.
 *   - AI *search / answer* crawlers (OAI-SearchBot, ChatGPT-User,
 *     PerplexityBot, Claude-SearchBot, …) always follow the `*` rules so the
 *     store can be cited. With the admin "Block AI model-training crawlers"
 *     setting, training-only bots get a full disallow group.
 *   - `Sitemap:` points at the sitemap index.
 *
 * Note: a named group REPLACES `*` for that bot, so named groups repeat the
 * full rule set.
 */
import type { MetadataRoute } from "next";

import { getStorefrontBaseUrl } from "@/lib/core/baseUrl";
import { getCrawlPolicySettings } from "@/lib/seo/siteIdentity";

/** Never crawlable, regardless of admin config. */
const HARD_DISALLOW = ["/_listing/", "/_search", "/api/", "/account", "/cart", "/checkout", "/*?q=", "/*&q="];
const FALLBACK_DISALLOW = ["/admin"];

/** Crawlers that only collect model-training data (not search / live answers). */
const AI_TRAINING_CRAWLERS = [
	"GPTBot",
	"Google-Extended",
	"CCBot",
	"ClaudeBot",
	"anthropic-ai",
	"Applebot-Extended",
	"Bytespider",
	"meta-externalagent",
	"cohere-training-data-crawler",
];

export const revalidate = 3600;

export default async function robots(): Promise<MetadataRoute.Robots> {
	const [base, policy] = await Promise.all([getStorefrontBaseUrl(), getCrawlPolicySettings().catch(() => ({ disallow: null, blockAiTraining: false }))]);
	const disallow = Array.from(new Set([...(policy.disallow ?? FALLBACK_DISALLOW), ...HARD_DISALLOW]));
	const rules: Array<{ userAgent: string | string[]; allow?: string; disallow: string | string[] }> = [{ userAgent: "*", allow: "/", disallow }];
	if (policy.blockAiTraining) {
		rules.push({ userAgent: AI_TRAINING_CRAWLERS, disallow: "/" });
	}
	return {
		rules,
		sitemap: `${base}/sitemap.xml`,
	};
}
