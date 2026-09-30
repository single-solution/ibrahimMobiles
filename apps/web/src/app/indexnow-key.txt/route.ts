/**
 * `GET /indexnow-key.txt` — IndexNow ownership proof. The admin submits
 * changed URLs with `keyLocation` pointing here (root directory, so every
 * storefront URL is covered). 404 unless `INDEXNOW_KEY` is set.
 */
import { readIndexNowKey } from "@store/shared";

export const dynamic = "force-static";
export const revalidate = 86400;

export function GET() {
	const key = readIndexNowKey();
	if (!key) {
		return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
	}
	return new Response(key, {
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=86400",
			"X-Robots-Tag": "noindex",
		},
	});
}
