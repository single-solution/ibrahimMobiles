import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { ok } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { clearSeoHealthProbeMemo, SEO_HEALTH_CACHE_TAG } from "@/lib/server/seoHealth";

/**
 * POST /api/seo/health/refresh — "Re-check now" on the SEO health page.
 * Drops the memoised storefront probes and the cached report so the next
 * read (dashboard card or checklist) re-runs every check.
 */
export async function POST(): Promise<NextResponse> {
	const { response } = await requireSession("settings_view");
	if (response) {
		return response;
	}
	clearSeoHealthProbeMemo();
	revalidateTag(SEO_HEALTH_CACHE_TAG, "max");
	return ok({ refreshed: true, timestamp: new Date().toISOString() });
}
