"use client";

import { useCallback, useEffect, useState } from "react";

import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import type { AdminAttribute, AdminBrand, AdminCategory, AdminGrade } from "@/types/models";
import { scheduleStateUpdate } from "@store/shared";

export interface CatalogEntitiesSeed {
	initialCategories: AdminCategory[];
	initialBrands: AdminBrand[];
	initialGrades: AdminGrade[];
	initialAttributes: AdminAttribute[];
}

/** Local copies of the catalog entity lists, re-seeded from props and refreshable from the API. */
export function useCatalogEntities({ initialCategories, initialBrands, initialGrades, initialAttributes }: CatalogEntitiesSeed) {
	const toast = useToast();

	const [categories, setCategories] = useState(initialCategories);
	const [brands, setBrands] = useState(initialBrands);
	const [grades, setGrades] = useState(initialGrades);
	const [attributes, setAttributes] = useState(initialAttributes);

	const refreshAll = useCallback(async () => {
		try {
			const [cats, brs, grds, attrs] = await Promise.all([
				apiFetch<{ items: AdminCategory[] }>("/api/categories?limit=100"),
				apiFetch<{ items: AdminBrand[] }>("/api/brands?limit=200"),
				apiFetch<{ items: AdminGrade[] }>("/api/grades?limit=100"),
				apiFetch<{ items: AdminAttribute[] }>("/api/attributes?limit=100"),
			]);
			setCategories(cats.items);
			setBrands(brs.items);
			setGrades(grds.items);
			setAttributes(attrs.items);
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Failed to refresh catalog.");
		}
	}, [toast]);

	useEffect(() => {
		scheduleStateUpdate(() => {
			setCategories(initialCategories);
		});
	}, [initialCategories]);
	useEffect(() => {
		scheduleStateUpdate(() => {
			setBrands(initialBrands);
		});
	}, [initialBrands]);
	useEffect(() => {
		scheduleStateUpdate(() => {
			setGrades(initialGrades);
		});
	}, [initialGrades]);
	useEffect(() => {
		scheduleStateUpdate(() => {
			setAttributes(initialAttributes);
		});
	}, [initialAttributes]);

	return { categories, brands, grades, attributes, refreshAll };
}
