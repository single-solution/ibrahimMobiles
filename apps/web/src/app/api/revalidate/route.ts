/**
 * POST /api/revalidate — on-demand storefront cache invalidation.
 *
 * The admin app is a separate Vercel project, so its `revalidateTag` calls
 * can't reach this deployment's data cache. Admin mutations call this
 * endpoint instead (fire-and-forget from `after()`):
 *
 *   POST /api/revalidate
 *   Authorization: Bearer <REVALIDATE_SECRET>
 *   { "tags": ["catalog", "offers"] }
 *
 * Tags in use (see `CACHE_TAGS` in `lib/core/cached.ts`): `storefront`
 * (everything), `settings`, `catalog`, `offers`. Busting a tag also expires
 * every ISR page whose render read a tagged entry.
 *
 * Uses `{ expire: 0 }` — NOT the `"max"` profile, which is stale-while-
 * revalidate (the next visitor would still see the old data). With
 * `expire: 0` the very next request re-renders with fresh data, so an admin
 * edit shows up on the next page load.
 */

import { createHash, timingSafeEqual } from "node:crypto";

import { revalidateTag } from "next/cache";

import { logger } from "@store/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lowercase slug-ish tags, optionally namespaced (`product:iphone-13`). */
const TAG_PATTERN = /^[a-z0-9][a-z0-9:_-]{0,127}$/;
const MAX_TAGS_PER_REQUEST = 32;
const MAX_BODY_BYTES = 4096;

const NO_STORE = { "Cache-Control": "no-store" };

function isAuthorized(request: Request): boolean {
	const secret = process.env.REVALIDATE_SECRET?.trim();
	if (!secret) {
		return false;
	}
	const authHeader = request.headers.get("authorization") ?? "";
	// Constant-time compare on fixed-length digests so neither the secret's
	// content nor its length leaks through response timing.
	const digest = (value: string) => createHash("sha256").update(value).digest();
	return timingSafeEqual(digest(authHeader), digest(`Bearer ${secret}`));
}

function json(body: unknown, status = 200): Response {
	return Response.json(body, { status, headers: NO_STORE });
}

export async function POST(request: Request) {
	if (!isAuthorized(request)) {
		return json({ error: "Unauthorized" }, 401);
	}

	const raw = await request.text();
	if (raw.length > MAX_BODY_BYTES) {
		return json({ error: "Body too large." }, 413);
	}

	let tags: unknown;
	try {
		tags = (JSON.parse(raw) as { tags?: unknown }).tags;
	} catch {
		return json({ error: "Invalid JSON body." }, 400);
	}

	if (!Array.isArray(tags) || tags.length === 0 || tags.length > MAX_TAGS_PER_REQUEST) {
		return json({ error: `Body must be { tags: string[] } with 1–${MAX_TAGS_PER_REQUEST} tags.` }, 400);
	}

	const invalid = tags.filter((tag) => typeof tag !== "string" || !TAG_PATTERN.test(tag));
	if (invalid.length > 0) {
		return json({ error: "Invalid tag(s).", invalid: invalid.slice(0, 5).map(String) }, 400);
	}

	const unique = Array.from(new Set(tags as string[]));
	for (const tag of unique) {
		revalidateTag(tag, { expire: 0 });
	}
	logger.info({ tags: unique }, "revalidate: tags expired");

	return json({ revalidated: unique });
}
