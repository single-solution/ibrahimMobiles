"use client";

/**
 * Categories workspace — responsive grid of category cards with inline brands, grades, and attributes.
 */

import { useCallback, useMemo, useState } from "react";
import { Plus, Sparkles } from "lucide-react";

import { apiFetch, ApiError } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@store/ui";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { WorkspacePrimaryAction } from "@/components/shared/workspaceUi";
import type { AdminAttribute, AdminBrand, AdminCategory, AdminGrade } from "@/types/models";

import { AttributeEditor } from "./AttributeEditor";
import { BrandEditor } from "./BrandEditor";
import { CategoryCard } from "./CategoryCard";
import { CategoryEditor } from "./CategoryEditor";
import { GradeEditor } from "./GradeEditor";
import { ALL_CATALOG_SECTIONS, catalogEntityKey, getWorkspaceCopy, type CatalogSection, type DeleteIntent, type DrawerKind } from "./categoriesWorkspaceHelpers";

interface CategoriesWorkspaceProps {
	initialCategories: AdminCategory[];
	initialBrands: AdminBrand[];
	initialGrades: AdminGrade[];
	initialAttributes: AdminAttribute[];
	visibleSections?: CatalogSection[];
	/** Renders inside the catalog workspace (no extra page chrome). */
	embedded?: boolean;
}

export function Categories({
	initialCategories,
	initialBrands,
	initialGrades,
	initialAttributes,
	visibleSections = ALL_CATALOG_SECTIONS,
	embedded = false,
}: CategoriesWorkspaceProps) {
	const toast = useToast();
	const initialCategoriesKey = useMemo(() => catalogEntityKey(initialCategories), [initialCategories]);
	const initialBrandsKey = useMemo(() => catalogEntityKey(initialBrands), [initialBrands]);
	const initialGradesKey = useMemo(() => catalogEntityKey(initialGrades), [initialGrades]);
	const initialAttributesKey = useMemo(() => catalogEntityKey(initialAttributes), [initialAttributes]);

	const [categories, setCategories] = useState(initialCategories);
	const [categoriesSeedKey, setCategoriesSeedKey] = useState(initialCategoriesKey);
	if (categoriesSeedKey !== initialCategoriesKey) {
		setCategoriesSeedKey(initialCategoriesKey);
		setCategories(initialCategories);
	}

	const [brands, setBrands] = useState(initialBrands);
	const [brandsSeedKey, setBrandsSeedKey] = useState(initialBrandsKey);
	if (brandsSeedKey !== initialBrandsKey) {
		setBrandsSeedKey(initialBrandsKey);
		setBrands(initialBrands);
	}

	const [grades, setGrades] = useState(initialGrades);
	const [gradesSeedKey, setGradesSeedKey] = useState(initialGradesKey);
	if (gradesSeedKey !== initialGradesKey) {
		setGradesSeedKey(initialGradesKey);
		setGrades(initialGrades);
	}

	const [attributes, setAttributes] = useState(initialAttributes);
	const [attributesSeedKey, setAttributesSeedKey] = useState(initialAttributesKey);
	if (attributesSeedKey !== initialAttributesKey) {
		setAttributesSeedKey(initialAttributesKey);
		setAttributes(initialAttributes);
	}

	const [drawer, setDrawer] = useState<DrawerKind>(null);
	const [deleteIntent, setDeleteIntent] = useState<DeleteIntent | null>(null);
	const [refreshing, setRefreshing] = useState(false);

	const refreshAll = useCallback(async () => {
		setRefreshing(true);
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
			const message = error instanceof ApiError ? error.message : "Failed to refresh categories.";
			toast.danger(message);
		} finally {
			setRefreshing(false);
		}
	}, [toast]);

	const visibleSectionSet = useMemo(() => new Set<CatalogSection>(visibleSections), [visibleSections]);
	const canManageCategories = visibleSections.length === 0;

	const grouped = useMemo(() => {
		return categories.map((category) => ({
			category,
			brands: brands.filter((brand) => brand.categorySlugs.includes(category.slug)),
			grades: grades.filter((grade) => grade.categorySlug === category.slug).sort((left, right) => left.label.localeCompare(right.label)),
			attributes: attributes.filter((attr) => attr.categorySlug === category.slug).sort((left, right) => left.label.localeCompare(right.label)),
		}));
	}, [categories, brands, grades, attributes]);

	const workspaceCopy = getWorkspaceCopy(visibleSections);

	async function handleConfirmDelete() {
		if (!deleteIntent) return;
		const { kind, id, label, unlinkFromCategorySlug } = deleteIntent;
		setDeleteIntent(null);
		try {
			if (kind === "brand" && unlinkFromCategorySlug) {
				const brand = brands.find((b) => b.id === id);
				if (!brand) return;
				const nextSlugs = brand.categorySlugs.filter((slug) => slug !== unlinkFromCategorySlug);
				if (nextSlugs.length === 0) {
					await apiFetch(`/api/brands/${id}`, { method: "DELETE" });
				} else {
					await apiFetch<AdminBrand>(`/api/brands/${id}`, {
						method: "PUT",
						json: { categorySlugs: nextSlugs },
					});
				}
				toast.success(`Removed brand "${label}".`);
			} else {
				const path = kind === "category" ? `/api/categories/${id}` : kind === "brand" ? `/api/brands/${id}` : kind === "grade" ? `/api/grades/${id}` : `/api/attributes/${id}`;
				await apiFetch(path, { method: "DELETE" });
				toast.success(`Deleted ${kind} "${label}".`);
			}
			await refreshAll();
		} catch (error) {
			const message = error instanceof ApiError ? error.message : `Failed to delete ${kind}.`;
			toast.danger(message);
		}
	}

	async function moveCategory(category: AdminCategory, direction: -1 | 1) {
		const currentIndex = categories.findIndex((item) => item.id === category.id);
		if (currentIndex === -1) {
			return;
		}
		const nextIndex = currentIndex + direction;
		if (nextIndex < 0 || nextIndex >= categories.length) {
			return;
		}
		const reorderedCategories = [...categories];
		const [movedCategory] = reorderedCategories.splice(currentIndex, 1);
		if (!movedCategory) {
			return;
		}
		reorderedCategories.splice(nextIndex, 0, movedCategory);
		try {
			await Promise.all(
				reorderedCategories.map((item, index) =>
					apiFetch<AdminCategory>(`/api/categories/${item.id}`, {
						method: "PUT",
						json: { sortOrder: index },
					}),
				),
			);
			await refreshAll();
		} catch (error) {
			const message = error instanceof ApiError ? error.message : "Failed to reorder category.";
			toast.danger(message);
		}
	}

	return (
		<>
			<header className={embedded ? "reveal mb-3 flex flex-wrap items-end justify-between gap-2" : "reveal flex flex-wrap items-end justify-between gap-3"}>
				<div>
					<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">
						{refreshing ? "Syncing…" : workspaceCopy.countLabel(categories.length)}
					</p>
					<p className={embedded ? "mt-0.5 max-w-prose text-[11px] text-[var(--color-ink-600)]" : "mt-1 max-w-prose text-[13px] text-[var(--color-ink-600)]"}>
						{workspaceCopy.description}
					</p>
				</div>
				{canManageCategories && <WorkspacePrimaryAction label="New category" iconElement={<Plus size={14} />} onClick={() => setDrawer({ kind: "category", category: null })} />}
			</header>

			{grouped.length === 0 ? (
				<div
					className={
						embedded
							? "reveal rounded-[var(--radius-lg)] border border-dashed border-[var(--color-ink-200)] bg-[var(--color-canvas-deep)] px-6 py-12 text-center"
							: "reveal mt-8 rounded-[var(--radius-lg)] border border-dashed border-[var(--color-ink-200)] bg-[var(--color-surface-muted)] px-6 py-16 text-center"
					}
				>
					<Sparkles size={26} className="mx-auto text-[var(--color-accent-600)]" aria-hidden />
					<p className="mt-3 text-[15px] font-semibold text-[var(--color-ink-900)]">{canManageCategories ? "Create your first category" : "No categories yet"}</p>
					<p className="mx-auto mt-1 max-w-prose text-[13px] text-[var(--color-ink-600)]">
						{canManageCategories
							? "Add a category tile for the storefront home grid and shop navigation."
							: "Create categories from the Categories page first, then manage this page's content under each category."}
					</p>
					{canManageCategories && (
						<div className="mt-5 flex justify-center">
							<Button type="button" variant="primary" size="md" leadingIcon={<Plus size={14} />} onClick={() => setDrawer({ kind: "category", category: null })}>
								Create category
							</Button>
						</div>
					)}
				</div>
			) : (
				<ul
					className={
						embedded
							? "reveal-stagger grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-2 2xl:grid-cols-3"
							: "reveal-stagger mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3"
					}
				>
					{grouped.map(({ category, brands: brandsForCategory, grades: gradesForCategory, attributes: attrsForCategory }, index) => (
						<li key={category.id} className="reveal h-full">
							<CategoryCard
								category={category}
								brands={brandsForCategory}
								grades={gradesForCategory}
								attributes={attrsForCategory}
								visibleSections={visibleSectionSet}
								canManageCategories={canManageCategories}
								isFirst={index === 0}
								isLast={index === grouped.length - 1}
								onEditCategory={() => setDrawer({ kind: "category", category })}
								onDeleteCategory={() =>
									setDeleteIntent({
										kind: "category",
										id: category.id,
										label: category.label,
									})
								}
								onMoveUp={() => moveCategory(category, -1)}
								onMoveDown={() => moveCategory(category, 1)}
								onAddBrand={() => setDrawer({ kind: "brand", category, brand: null })}
								onEditBrand={(brand) => setDrawer({ kind: "brand", category, brand })}
								onRemoveBrand={(brand) =>
									setDeleteIntent({
										kind: "brand",
										id: brand.id,
										label: brand.name,
										unlinkFromCategorySlug: category.slug,
									})
								}
								onAddGrade={() => setDrawer({ kind: "grade", category, grade: null })}
								onEditGrade={(grade) => setDrawer({ kind: "grade", category, grade })}
								onDeleteGrade={(grade) =>
									setDeleteIntent({
										kind: "grade",
										id: grade.id,
										label: grade.label,
									})
								}
								onAddAttribute={() =>
									setDrawer({
										kind: "attribute",
										category,
										attribute: null,
									})
								}
								onEditAttribute={(attribute) => setDrawer({ kind: "attribute", category, attribute })}
								onDeleteAttribute={(attribute) =>
									setDeleteIntent({
										kind: "attribute",
										id: attribute.id,
										label: attribute.label,
									})
								}
							/>
						</li>
					))}
				</ul>
			)}

			<CategoryEditor isOpen={drawer?.kind === "category"} onClose={() => setDrawer(null)} category={drawer?.kind === "category" ? drawer.category : null} onSaved={refreshAll} />
			{drawer?.kind === "brand" && (
				<BrandEditor
					isOpen
					onClose={() => setDrawer(null)}
					category={drawer.category}
					brand={drawer.brand}
					siblings={brands.filter((b) => b.categorySlugs.includes(drawer.category.slug))}
					onSaved={refreshAll}
				/>
			)}
			{drawer?.kind === "grade" && <GradeEditor isOpen onClose={() => setDrawer(null)} category={drawer.category} grade={drawer.grade} onSaved={refreshAll} />}
			{drawer?.kind === "attribute" && (
				<AttributeEditor
					isOpen
					onClose={() => setDrawer(null)}
					category={drawer.category}
					attribute={drawer.attribute}
					brands={brands.filter((row) => row.categorySlugs.includes(drawer.category.slug))}
					grades={grades.filter((row) => row.categorySlug === drawer.category.slug)}
					onSaved={refreshAll}
				/>
			)}

			<ConfirmDialog
				isOpen={deleteIntent !== null}
				onCancel={() => setDeleteIntent(null)}
				onConfirm={handleConfirmDelete}
				title={deleteIntent ? `Delete "${deleteIntent.label}"?` : "Delete"}
				message={
					deleteIntent?.kind === "brand" && deleteIntent.unlinkFromCategorySlug
						? "If this brand isn't linked to any other category it will be removed entirely."
						: "This cannot be undone."
				}
				confirmLabel="Delete"
				tone="danger"
			/>
		</>
	);
}
