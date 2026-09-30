import type { parseCatalogDeleteParam } from "@/lib/url/catalogDrawerUrl";
import type { AdminAttribute, AdminBrand, AdminCategory, AdminGrade } from "@/types/models";

import type { DeleteIntent } from "./categoriesCatalogTypes";

/** Resolves a parsed `?delete=kind:id` URL param into a delete intent against the loaded catalog rows. */
export function resolveCatalogDeleteIntent(
	parsed: ReturnType<typeof parseCatalogDeleteParam>,
	{
		categories,
		brands,
		grades,
		attributes,
		selectedCategory,
	}: {
		categories: AdminCategory[];
		brands: AdminBrand[];
		grades: AdminGrade[];
		attributes: AdminAttribute[];
		selectedCategory: AdminCategory | null;
	},
): DeleteIntent | null {
	if (!parsed) {
		return null;
	}
	if (parsed.kind === "category") {
		const category = categories.find((row) => row.id === parsed.id);
		if (!category) {
			return null;
		}
		return {
			kind: "category",
			id: category.id,
			label: category.label,
		};
	}
	if (parsed.kind === "brand") {
		const brand = brands.find((row) => row.id === parsed.id);
		if (!brand || !selectedCategory) {
			return null;
		}
		return {
			kind: "brand",
			id: brand.id,
			label: brand.name,
			unlinkFromCategorySlug: selectedCategory.slug,
		};
	}
	if (parsed.kind === "grade") {
		const grade = grades.find((row) => row.id === parsed.id);
		if (!grade) {
			return null;
		}
		return { kind: "grade", id: grade.id, label: grade.label };
	}
	const attribute = attributes.find((row) => row.id === parsed.id);
	if (!attribute) {
		return null;
	}
	return {
		kind: "attribute",
		id: attribute.id,
		label: attribute.label,
	};
}
