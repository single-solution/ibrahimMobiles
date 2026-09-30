"use client";

import { useMemo } from "react";
import { compareAlphabetically } from "@store/shared";

import type { AdminAttribute, AdminBrand, AdminGrade } from "@/types/models";

import { matchesQuery } from "./categoriesCatalogTypes";

/** Brand / grade / attribute rows for the selected category, sorted and filtered by the row search. */
export function useCategoryCatalogRows({
	brands,
	grades,
	attributes,
	selectedCategorySlug,
	rowQuery,
}: {
	brands: AdminBrand[];
	grades: AdminGrade[];
	attributes: AdminAttribute[];
	selectedCategorySlug: string | null;
	rowQuery: string;
}) {
	const brandsForCategory = useMemo(() => {
		if (!selectedCategorySlug) return [];
		return brands.filter((row) => row.categorySlugs.includes(selectedCategorySlug)).sort((left, right) => compareAlphabetically(left.name, right.name));
	}, [brands, selectedCategorySlug]);

	const gradesForCategory = useMemo(() => {
		if (!selectedCategorySlug) return [];
		return grades.filter((row) => row.categorySlug === selectedCategorySlug).sort((left, right) => compareAlphabetically(left.label, right.label));
	}, [grades, selectedCategorySlug]);

	const attributesForCategory = useMemo(() => {
		if (!selectedCategorySlug) return [];
		return attributes.filter((row) => row.categorySlug === selectedCategorySlug).sort((left, right) => compareAlphabetically(left.label, right.label));
	}, [attributes, selectedCategorySlug]);

	const filteredBrands = useMemo(() => {
		if (!rowQuery.trim()) return brandsForCategory;
		return brandsForCategory.filter((row) => matchesQuery([row.name, row.slug].join(" "), rowQuery));
	}, [brandsForCategory, rowQuery]);

	const filteredGrades = useMemo(() => {
		if (!rowQuery.trim()) return gradesForCategory;
		return gradesForCategory.filter((row) => matchesQuery([row.label, row.slug, row.notes].join(" "), rowQuery));
	}, [gradesForCategory, rowQuery]);

	const filteredAttributes = useMemo(() => {
		if (!rowQuery.trim()) return attributesForCategory;
		return attributesForCategory.filter((row) => matchesQuery([row.label, row.slug, row.unit ?? "", row.cardPosition].join(" "), rowQuery));
	}, [attributesForCategory, rowQuery]);

	return { filteredBrands, filteredGrades, filteredAttributes };
}
