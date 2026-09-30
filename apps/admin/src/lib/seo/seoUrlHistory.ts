/**
 * URL hygiene for catalog mutations:
 *
 *   - Slug history: when a product/category slug changes, the old slug is
 *     kept in `previousSlugs` so the storefront can 308-redirect it to the
 *     new URL (links, bookmarks and rankings survive the rename).
 *   - IndexNow: best-effort ping (Bing, Yandex, Seznam, …) for URLs whose
 *     content changed. Runs in `after()` so it never delays the response,
 *     and only when `INDEXNOW_KEY` is set.
 */

import { after } from "next/server";

import { Category, getStoreSettings, Product } from "@store/db";
import { logger, readIndexNowKey, resolvePublicSiteUrl, submitIndexNow } from "@store/shared";

/** Remember `oldSlug` on the product and make sure the live slug isn't also listed as "previous". */
export async function recordProductSlugChange(productId: string, oldSlug: string | undefined, newSlug: string | undefined): Promise<void> {
	if (!oldSlug || !newSlug || oldSlug === newSlug) {
		return;
	}
	await Product.updateOne({ _id: productId }, { $addToSet: { previousSlugs: oldSlug.toLowerCase() } });
	await Product.updateOne({ _id: productId }, { $pull: { previousSlugs: newSlug.toLowerCase() } });
	// Another product may have used `newSlug` long ago — the live slug wins, so drop the stale alias.
	await Product.updateMany({ _id: { $ne: productId }, previousSlugs: newSlug.toLowerCase() }, { $pull: { previousSlugs: newSlug.toLowerCase() } });
}

export async function recordCategorySlugChange(categoryId: string, oldSlug: string | undefined, newSlug: string | undefined): Promise<void> {
	if (!oldSlug || !newSlug || oldSlug === newSlug) {
		return;
	}
	await Category.updateOne({ _id: categoryId }, { $addToSet: { previousSlugs: oldSlug.toLowerCase() } });
	await Category.updateOne({ _id: categoryId }, { $pull: { previousSlugs: newSlug.toLowerCase() } });
	await Category.updateMany({ _id: { $ne: categoryId }, previousSlugs: newSlug.toLowerCase() }, { $pull: { previousSlugs: newSlug.toLowerCase() } });
}

/** Storefront paths affected by a product change (current + previous URL + its listing). */
export function productIndexNowPaths(input: { slug: string; categorySlug: string; previousSlug?: string; previousCategorySlug?: string }): string[] {
	const paths = [`/${input.categorySlug}/${input.slug}`, `/${input.categorySlug}`];
	if (input.previousSlug && (input.previousSlug !== input.slug || (input.previousCategorySlug && input.previousCategorySlug !== input.categorySlug))) {
		paths.push(`/${input.previousCategorySlug ?? input.categorySlug}/${input.previousSlug}`);
	}
	return paths;
}

/**
 * Schedule an IndexNow submission after the response is sent. Relative
 * paths are resolved against the configured public storefront URL.
 */
export function scheduleIndexNow(paths: ReadonlyArray<string>): void {
	if (!readIndexNowKey() || paths.length === 0) {
		return;
	}
	after(async () => {
		try {
			const settings = await getStoreSettings();
			const siteUrl = resolvePublicSiteUrl(settings.publicSiteUrl);
			const result = await submitIndexNow(
				siteUrl,
				paths.map((path) => `${siteUrl}${path.startsWith("/") ? path : `/${path}`}`),
			);
			if (result.error || (result.status !== null && result.status >= 400)) {
				logger.warn({ result }, "indexnow: submission not accepted");
			}
		} catch (error) {
			logger.warn({ error }, "indexnow: submission failed");
		}
	});
}
