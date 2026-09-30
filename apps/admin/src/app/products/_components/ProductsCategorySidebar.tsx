"use client";

import { classNames, emptyStructuredContent } from "@store/shared";

import { CatalogSearchField } from "@/components/shared/catalogWorkspaceUi";
import { LucideIconRenderer } from "@/components/icons/LucideIconRenderer";
import type { AdminCategory } from "@/types/models";

export interface CategoryNavItem {
	category: AdminCategory;
	totalCount: number;
}

const UNCATEGORIZED_SLUG = "uncategorized";

/** Sidebar rows: every catalog category plus an "Uncategorized" bucket for orphans. */
export function buildCategoryNav(categories: AdminCategory[], categoryCounts: Record<string, number>): CategoryNavItem[] {
	const knownSlugs = new Set(categories.map((row) => row.slug));
	const items: CategoryNavItem[] = categories.map((category) => ({
		category,
		totalCount: categoryCounts[category.slug] ?? 0,
	}));

	const orphanTotal = Object.entries(categoryCounts)
		.filter(([slug]) => !knownSlugs.has(slug))
		.reduce((sum, [, count]) => sum + count, 0);

	if (orphanTotal > 0) {
		items.push({
			category: {
				id: UNCATEGORIZED_SLUG,
				slug: UNCATEGORIZED_SLUG,
				label: "Uncategorized",
				description: "",
				icon: "package",
				isActive: true,
				sortOrder: 999,
				content: emptyStructuredContent(),
				createdAt: "",
				updatedAt: "",
			},
			totalCount: orphanTotal,
		});
	}

	return items;
}

export function CategorySidebar({
	items,
	selectedSlug,
	onSelect,
	categoryQuery,
	onCategoryQueryChange,
	isFiltered,
}: {
	items: CategoryNavItem[];
	selectedSlug: string | null;
	onSelect: (slug: string) => void;
	categoryQuery: string;
	onCategoryQueryChange: (value: string) => void;
	isFiltered: boolean;
}) {
	return (
		<>
			<aside className="hidden w-44 shrink-0 flex-col border-b border-[var(--color-ink-100)] bg-[var(--color-canvas)] p-2.5 lg:flex lg:border-b-0 lg:border-r xl:w-48">
				<p className="pb-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">
					Categories
					{isFiltered && items.length > 0 ? <span className="ml-1 font-medium normal-case tracking-normal text-[var(--color-ink-400)]">({items.length})</span> : null}
				</p>
				<CatalogSearchField value={categoryQuery} onChange={onCategoryQueryChange} placeholder="Search…" aria-label="Search categories" className="mb-2 w-full shrink-0" />
				<nav aria-label="Product categories" className="-mx-1 flex-1 overflow-y-auto">
					{items.length === 0 ? (
						<p className="px-2 py-3 text-[11px] text-[var(--color-ink-500)]">No categories match your search.</p>
					) : (
						<ul className="reveal-stagger flex flex-col gap-0.5">
							{items.map(({ category, totalCount }) => {
								const isSelected = category.slug === selectedSlug;

								return (
									<li key={category.slug} className="reveal">
										<button
											type="button"
											onClick={() => onSelect(category.slug)}
											className={classNames(
												"flex w-full items-center gap-1.5 rounded-[var(--radius-md)] px-2 py-1.5 text-left text-xs transition-colors",
												isSelected
													? "bg-[var(--color-accent-100)] font-semibold text-[var(--color-accent-900)]"
													: "text-[var(--color-ink-700)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink-900)]",
											)}
										>
											<LucideIconRenderer name={category.icon} size={13} strokeWidth={2.2} className="shrink-0" aria-hidden />
											<span className="min-w-0 flex-1 truncate">{category.label}</span>
											<span
												className={classNames(
													"shrink-0 rounded-full px-1 py-0.5 text-[9px] font-semibold tabular-nums",
													isSelected ? "bg-[var(--color-accent-200)] text-[var(--color-accent-900)]" : "bg-[var(--color-ink-100)] text-[var(--color-ink-600)]",
												)}
											>
												{totalCount}
											</span>
										</button>
									</li>
								);
							})}
						</ul>
					)}
				</nav>
			</aside>

			<div className="shrink-0 border-b border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-2.5 py-2 lg:hidden">
				<CatalogSearchField value={categoryQuery} onChange={onCategoryQueryChange} placeholder="Search categories…" aria-label="Search categories" className="mb-2 w-full" />
				<nav aria-label="Product categories" className="reveal-stagger -mx-1 flex gap-1 overflow-x-auto">
					{items.length === 0 ? (
						<p className="px-1 text-[11px] text-[var(--color-ink-500)]">No categories match.</p>
					) : (
						items.map(({ category, totalCount }) => {
							const isSelected = category.slug === selectedSlug;

							return (
								<button
									key={category.slug}
									type="button"
									onClick={() => onSelect(category.slug)}
									className={classNames(
										"reveal inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
										isSelected
											? "border-[var(--color-accent-500)] bg-[var(--color-accent-100)] text-[var(--color-accent-900)]"
											: "border-[var(--color-ink-200)] bg-[var(--color-surface)] text-[var(--color-ink-700)]",
									)}
								>
									<LucideIconRenderer name={category.icon} size={12} strokeWidth={2.2} aria-hidden />
									{category.label}
									<span className="tabular-nums text-[9px] opacity-80">{totalCount}</span>
								</button>
							);
						})
					)}
				</nav>
			</div>
		</>
	);
}
