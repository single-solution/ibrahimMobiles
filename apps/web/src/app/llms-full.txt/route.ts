import { connectDB, Product as ProductModel } from "@store/db";
import { formatPrice } from "@store/shared";
import { getCategoriesCached, getGradesCached, getStoreSettingsCached } from "@/lib/core/cached";
import { getStorefrontBaseUrl } from "@/lib/core/baseUrl";

export const revalidate = 3600;

interface ProductDoc {
	name: string;
	slug: string;
	brandName: string;
	categorySlug: string;
	variants: Array<{
		gradeSlug: string;
		priceRupees: number;
		quantity: number;
	}>;
}

export async function GET() {
	const [store, categories, grades, baseUrl] = await Promise.all([
		getStoreSettingsCached(),
		getCategoriesCached().catch(() => []),
		getGradesCached().catch(() => []),
		getStorefrontBaseUrl(),
	]);

	let products: ProductDoc[] = [];
	try {
		await connectDB();
		products = await ProductModel.find({
			isArchived: false,
			isVisible: true,
		})
			.select({
				name: 1,
				slug: 1,
				brandName: 1,
				categorySlug: 1,
				"variants.gradeSlug": 1,
				"variants.priceRupees": 1,
				"variants.quantity": 1,
			})
			.sort({ updatedAt: -1 })
			.limit(500)
			.lean<ProductDoc[]>();
	} catch {
		products = [];
	}

	const siteName = store.siteName?.trim() || "Ibrahim Mobile Store";
	const activeCategories = categories.filter((c) => c.isActive);
	const gradeMap = new Map(grades.map((g) => [g.slug, g.label]));

	const categoryMap = new Map(activeCategories.map((c) => [c.slug, c.label]));

	const productsByCategory = new Map<string, ProductDoc[]>();
	for (const prod of products) {
		const list = productsByCategory.get(prod.categorySlug) ?? [];
		list.push(prod);
		productsByCategory.set(prod.categorySlug, list);
	}

	let catalogSection = "";
	for (const [catSlug, catLabel] of categoryMap.entries()) {
		const prods = productsByCategory.get(catSlug) ?? [];
		if (prods.length === 0) continue;

		catalogSection += `\n### Category: ${catLabel} (${baseUrl}/${catSlug})\n\n`;
		for (const p of prods) {
			const prices = (p.variants ?? []).map((v) => v.priceRupees).filter((pr) => pr > 0);
			const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
			const maxPrice = prices.length > 0 ? Math.max(...prices) : 0;
			const priceText =
				minPrice > 0
					? minPrice === maxPrice
						? `PKR ${formatPrice(minPrice)}`
						: `PKR ${formatPrice(minPrice)} - ${formatPrice(maxPrice)}`
					: "Contact for price";

			const gradeNames = [
				...new Set(
					(p.variants ?? [])
						.map((v) => gradeMap.get(v.gradeSlug) || v.gradeSlug)
						.filter(Boolean),
				),
			].join(", ");

			const prodUrl = `${baseUrl}/${p.categorySlug}/${p.slug}`;
			catalogSection += `- [${p.brandName} ${p.name}](${prodUrl})\n  - Price: ${priceText}\n  - Grades: ${gradeNames || "Standard"}\n  - URL: ${prodUrl}\n`;
		}
	}

	const markdown = `# ${siteName} — Full Catalog Index
> Inspected and Certified Mobile Devices, Gadgets, and Accessories with Warranty in Pakistan.

- Store Origin: ${baseUrl}
- Location: ${store.storeAddressLine1 || "Hall Road, Lahore, Pakistan"}
- Contact: ${store.supportPhone || "+92 311 4512735"} | WhatsApp: ${store.whatsappNumber || "+923114512735"}
- Currency: PKR (Pakistani Rupee)
- Nationwide Cash on Delivery (COD) Available

## Products by Category
${catalogSection}
`;

	return new Response(markdown, {
		status: 200,
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
		},
	});
}
