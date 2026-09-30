import { unstable_cache } from "next/cache";

import { ok } from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { computeOffersRevision } from "@/lib/pricing/computeOffersRevision";

export const dynamic = "force-dynamic";

const OFFERS_REVISION_PER_MINUTE = 120;

/** Anonymous, identical for every visitor → CDN cacheable. */
const PUBLIC_CACHE_HEADERS = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

/** Tag-busted by admin offer edits (`offers`); TTL is only a safety net. */
const computeOffersRevisionCached = unstable_cache(computeOffersRevision, ["storefront-offers-revision-v1"], {
	revalidate: process.env.NODE_ENV === "production" ? 3600 : 1,
	tags: ["storefront", "offers"],
});

/**
 * Kept for compatibility (the storefront client no longer polls it — it
 * re-fetches `/api/offers` on tab-visible, at most every 5 minutes).
 */
export async function GET(request: Request) {
	const limited = await enforcePublicRateLimit(request, {
		scope: "storefront-offers-revision",
		max: OFFERS_REVISION_PER_MINUTE,
		windowMs: 60_000,
	});
	if (limited) {
		return limited;
	}

	const revision = await computeOffersRevisionCached();
	return ok({ revision }, { headers: PUBLIC_CACHE_HEADERS });
}
