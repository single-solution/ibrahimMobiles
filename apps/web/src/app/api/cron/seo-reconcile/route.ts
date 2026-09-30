import { revalidateTag } from "next/cache";

import { reconcileAllSeoSurfaces } from "@store/db";
import { logger } from "@store/shared";

import { isCronRequestAuthorized } from "@/lib/api/cronAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Nightly SEO reconciliation: refresh intent-surface stats and expire catalog
 * caches. Idempotent — it recomputes every surface from the live catalog and
 * overwrites, so a repeated or overlapping run converges on the same state.
 * Each run also expires the `catalog` cache tag, so schedule it about daily
 * rather than every few minutes.
 */
export async function GET(request: Request) {
	if (!isCronRequestAuthorized(request)) {
		return new Response("Unauthorized", { status: 401 });
	}

	try {
		const result = await reconcileAllSeoSurfaces();
		// Surfaces feed catalog pages only — expire now so the next visitor sees fresh stats.
		revalidateTag("catalog", { expire: 0 });
		return Response.json({ ok: true, ...result });
	} catch (error) {
		logger.error({ error }, "cron/seo-reconcile: failed");
		return Response.json({ ok: false, error: "Reconciliation failed" }, { status: 500 });
	}
}
