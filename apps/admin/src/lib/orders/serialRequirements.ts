/**
 * Which order lines need an IMEI/serial per unit before dispatch — decided by
 * the line's category (`Category.requiresSerial`, auto-on for phone-like
 * categories). Legacy lines without a `categorySlug` snapshot fall back to
 * the product's current category.
 */

import { Category, Product } from "@store/db";
import { missingSerialCount, resolveCategoryRequiresSerial } from "@store/shared";

interface SerialLine {
	_id?: unknown;
	productId: unknown;
	productName: string;
	quantity: number;
	categorySlug?: string;
	serials?: string[];
}

/** Item ids (string) whose category requires serials. */
export async function loadSerialRequiredItemIds(items: readonly SerialLine[]): Promise<Set<string>> {
	const missingCategory = items.filter((line) => !line.categorySlug).map((line) => String(line.productId));
	const productCategories = new Map<string, string>();
	if (missingCategory.length > 0) {
		const products = await Product.find({ _id: { $in: missingCategory } })
			.select("categorySlug")
			.lean<Array<{ _id: unknown; categorySlug: string }>>();
		for (const product of products) {
			productCategories.set(String(product._id), product.categorySlug);
		}
	}
	const slugFor = (line: SerialLine) => line.categorySlug || productCategories.get(String(line.productId)) || "";
	const slugs = [...new Set(items.map(slugFor).filter(Boolean))];
	const categories = slugs.length
		? await Category.find({ slug: { $in: slugs } })
				.select("slug label requiresSerial")
				.lean<Array<{ slug: string; label: string; requiresSerial?: boolean }>>()
		: [];
	const requiredSlugs = new Set(categories.filter((category) => resolveCategoryRequiresSerial(category)).map((category) => category.slug));
	return new Set(items.filter((line) => requiredSlugs.has(slugFor(line))).map((line) => String(line._id)));
}

/** Product names of required lines still missing IMEI/serials. */
export function linesMissingSerials(items: readonly SerialLine[], requiredIds: ReadonlySet<string>): string[] {
	return items.filter((line) => requiredIds.has(String(line._id)) && missingSerialCount(line) > 0).map((line) => line.productName);
}
