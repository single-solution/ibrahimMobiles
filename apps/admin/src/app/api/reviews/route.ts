import { ok } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { loadAdminReviews } from "@/lib/reviews/reviewAdmin";

export const dynamic = "force-dynamic";

/** `GET /api/reviews?status=pending|approved|rejected&cursor=ISO` — moderation queue. */
export async function GET(request: Request) {
	const { response } = await requireSession("review_manage");
	if (response) {
		return response;
	}
	const url = new URL(request.url);
	return ok(await loadAdminReviews({ status: url.searchParams.get("status"), cursor: url.searchParams.get("cursor") }));
}
