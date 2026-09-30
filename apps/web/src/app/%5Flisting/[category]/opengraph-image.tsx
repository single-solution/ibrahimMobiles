/**
 * Same OG card as `/<category>` — the filtered (dynamic) listing variant is
 * served at the `/<category>?…` URL via a rewrite and must keep its og:image.
 * Segment config is repeated literally (Next reads it statically).
 */
import CategoryOgImage from "@/app/[category]/opengraph-image";

export const runtime = "nodejs";
export const contentType = "image/png";
export const size = { width: 1200, height: 630 };
export const revalidate = 86_400;
export const alt = "Category preview";

export default CategoryOgImage;
