import { unstable_cache } from "next/cache";

import { buildMerchantFeedRows, STORE_COUNTRY, STORE_CURRENCY, type MerchantFeedRow } from "@store/shared";

import { getAttributesCached, getCategoriesCached, getGradesCached, getStoreSettingsCached, STOREFRONT_CACHE_TAG } from "@/lib/core/cached";
import { getAllPublicProductsForFeed } from "@/lib/core/queries";
import { getSeoSettings } from "@/lib/seo/seoSettings";

/**
 * Feed rows for Google Merchant Center / Meta / TikTok. `sale_price` is not
 * emitted: storefront offers apply at cart/checkout, so the PDP (the
 * feed's landing page) shows the base price — a feed sale price would
 * mismatch it and get items disapproved.
 */
const loadMerchantFeedRowsInner = unstable_cache(
	async (): Promise<MerchantFeedRow[]> => {
		const [products, grades, attributes, categories, seoSettings, store] = await Promise.all([
			getAllPublicProductsForFeed(),
			getGradesCached(),
			getAttributesCached(),
			getCategoriesCached(),
			getSeoSettings(),
			getStoreSettingsCached(),
		]);
		return buildMerchantFeedRows({
			products,
			grades,
			attributes,
			categories: categories.map((category) => ({ slug: category.slug, label: category.label })),
			siteUrl: seoSettings.siteUrl,
			storeName: seoSettings.seoStoreName.trim() || seoSettings.siteName,
			shipping: { courierFlatFeeRupees: store.courierFlatFeeRupees, freeDeliveryThresholdRupees: store.freeDeliveryThresholdRupees },
			currency: STORE_CURRENCY,
			country: STORE_COUNTRY,
		});
	},
	["storefront-merchant-feed-v2"],
	{ revalidate: 3600, tags: [STOREFRONT_CACHE_TAG] },
);

export function getMerchantFeedRowsCached(): Promise<MerchantFeedRow[]> {
	return loadMerchantFeedRowsInner();
}
