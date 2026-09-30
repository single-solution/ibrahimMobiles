import { ShopCategoryPageLoading } from "@/components/shared/ShopListingSkeleton";

/** Search results skeleton (banner + grid) while `/?q=…` streams in. */
export default function CatalogSearchLoading() {
	return <ShopCategoryPageLoading includeHero />;
}
