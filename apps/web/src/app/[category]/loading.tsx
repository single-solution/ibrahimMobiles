import { ShopCategoryPageLoading } from "@/components/shared/ShopListingSkeleton";

/** Listing shell incl. the intro banner (the banner now lives in the page, not the layout). */
export default function ShopCategoryLoading() {
	return <ShopCategoryPageLoading includeHero />;
}
