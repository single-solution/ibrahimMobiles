import { createHash, timingSafeEqual } from "node:crypto";

import { revalidateTag } from "next/cache";

import { reconcileAllSeoSurfaces } from "@store/db";
import { logger } from "@store/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isAuthorized(request: Request): boolean {
	const secret = process.env.CRON_SECRET?.trim();
	if (!secret) {
		return false;
	}
	const authHeader = request.headers.get("authorization") ?? "";
	// Constant-time compare on fixed-length digests so neither the secret's
	// content nor its length leaks through response timing.
	const digest = (value: string) => createHash("sha256").update(value).digest();
	return timingSafeEqual(digest(authHeader), digest(`Bearer ${secret}`));
}

/** Nightly SEO reconciliation: refresh intent-surface stats and expire catalog caches. */
export async function GET(request: Request) {
	if (!isAuthorized(request)) {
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
