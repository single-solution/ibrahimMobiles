import { Suspense } from "react";

import { ProductsCatalog } from "@/app/products/_components/ProductsCatalog";
import { CatalogWorkspaceSkeleton } from "@/components/loading/CatalogWorkspaceSkeleton";
import { adminCatalogPageClass } from "@/components/shared/workspaceUi";

import { loadAdminProductCatalogCached, loadAdminProductCategoryCounts, loadAdminProductsPage } from "@/lib/cached";
import { parseCsvParam, UNCATEGORIZED_PRODUCT_CATEGORY } from "@/lib/server/productListQuery";
import { firstParam, type AdminPageSearchParams } from "@/lib/server/searchParams";
import { requirePagePermission } from "@/lib/server/requirePageSession";

export const dynamic = "force-dynamic";

/**
 * Admin products index.
 *
 * Static-first: shell + Suspense skeleton render synchronously; the cached
 * catalog, per-category counts and the first (filter/search-aware) page of
 * products stream in once Mongo resolves. Deeper pages load from
 * `GET /api/products` as the operator scrolls. Cache is busted by
 * `bustAdminCaches()` on any product mutation.
 */
export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<AdminPageSearchParams> }) {
	await requirePagePermission("product_view", "/products");
	const params = await searchParams;
	return (
		<div className={adminCatalogPageClass}>
			<section className="flex min-h-0 flex-1 flex-col">
				<Suspense fallback={<CatalogWorkspaceSkeleton />}>
					<ProductsCatalogData params={params} />
				</Suspense>
			</section>
		</div>
	);
}

async function ProductsCatalogData({ params }: { params: AdminPageSearchParams }) {
	const [catalog, categoryCounts] = await Promise.all([loadAdminProductCatalogCached(), loadAdminProductCategoryCounts()]);

	// Same default the workspace used client-side: the requested category if it
	// exists, else the first category with products, else the first category.
	const knownSlugs = new Set(catalog.categories.map((category) => category.slug));
	const hasOrphans = Object.entries(categoryCounts).some(([slug, count]) => count > 0 && !knownSlugs.has(slug));
	const requested = firstParam(params.category);
	const isValidRequest = Boolean(requested) && (knownSlugs.has(requested) || (requested === UNCATEGORIZED_PRODUCT_CATEGORY && hasOrphans));
	const fallback = catalog.categories.find((category) => (categoryCounts[category.slug] ?? 0) > 0) ?? catalog.categories[0];
	const category = isValidRequest ? requested : (fallback?.slug ?? (hasOrphans ? UNCATEGORIZED_PRODUCT_CATEGORY : undefined));

	const initial = await loadAdminProductsPage({
		category,
		search: firstParam(params.q),
		brands: parseCsvParam(firstParam(params.brand)),
		grades: parseCsvParam(firstParam(params.grade)),
		stock: firstParam(params.stock),
		status: firstParam(params.status),
		featured: firstParam(params.featured),
		photos: firstParam(params.photos),
	});
	return <ProductsCatalog initial={initial} categoryCounts={categoryCounts} catalog={catalog} />;
}
