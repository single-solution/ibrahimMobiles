import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { Offer as OfferModel, connectDB } from "@store/db";
import { isOfferActiveSchedule, serverError, toActiveOffer, type ActiveOffer } from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";

export const dynamic = "force-dynamic";

const OFFERS_PER_MINUTE = 60;

/**
 * Anonymous and identical for every visitor (no session/cart input) → CDN
 * cacheable. 60s bounds how late a scheduled offer window flips.
 */
const PUBLIC_CACHE_HEADERS = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

/**
 * All `isActive` offers, mapped. Cached across requests (tags mirror
 * `CACHE_TAGS` in `lib/core/cached.ts`; admin busts `offers`). The schedule
 * window is evaluated per request below, never baked into the cache.
 */
const loadActiveOfferRows = unstable_cache(
	async (): Promise<ActiveOffer[]> => {
		await connectDB();
		const docs = await OfferModel.find({ isActive: true }).sort({ sortOrder: 1, createdAt: -1 }).lean();
		return docs.map((doc) => toActiveOffer(doc));
	},
	["storefront-api-offers-v1"],
	{ revalidate: process.env.NODE_ENV === "production" ? 3600 : 1, tags: ["storefront", "offers"] },
);

export async function GET(request: Request) {
	const limited = await enforcePublicRateLimit(request, {
		scope: "storefront-offers",
		max: OFFERS_PER_MINUTE,
		windowMs: 60_000,
	});
	if (limited) {
		return limited;
	}

	try {
		const offers = await loadActiveOfferRows();
		const now = new Date();
		const activeOffers = offers.filter((offer) => isOfferActiveSchedule(offer.schedule, now));

		return NextResponse.json(activeOffers, { headers: PUBLIC_CACHE_HEADERS });
	} catch {
		return serverError("An unexpected error occurred");
	}
}
