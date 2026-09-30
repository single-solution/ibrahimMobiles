/**
 * `GET /api/products/{id}/reviews?page=N` — approved reviews for the PDP
 * "Show more" button. Anonymous + non-personalised → CDN-cacheable; page 1
 * is also server-rendered on the PDP.
 */
import { badRequest, isValidId, ok, PER_MINUTE_WINDOW_MS } from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { getApprovedReviewPage, MAX_REVIEW_PAGES } from "@/lib/reviews/reviewQueries";

const PUBLIC_CACHE_HEADERS = { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" };
const REVIEWS_PER_MINUTE = 60;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const limited = await enforcePublicRateLimit(request, { scope: "storefront-reviews", max: REVIEWS_PER_MINUTE, windowMs: PER_MINUTE_WINDOW_MS });
	if (limited) {
		return limited;
	}
	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid product id.");
	}
	const rawPage = Number(new URL(request.url).searchParams.get("page") ?? "1");
	const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= MAX_REVIEW_PAGES ? rawPage : 1;
	return ok(await getApprovedReviewPage(id, page), { headers: PUBLIC_CACHE_HEADERS });
}
