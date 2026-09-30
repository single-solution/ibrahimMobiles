"use client";

import { ChevronDown, ChevronUp, Pencil, Tag, Trash2 } from "lucide-react";

import type { AdminAttribute, AdminBrand, AdminCategory, AdminGrade } from "@/types/models";
import { StructuredContentFullPreview } from "@/components/forms/StructuredContentRenderer";

import { CatalogVisibilityToggle } from "./CatalogVisibilityToggle";
import { CardBlock, CardIconButton, CategoryIconBlock, EmptyBlock } from "./CategoryCardParts";
import type { CatalogSection } from "./categoriesWorkspaceHelpers";

export interface CategoryCardProps {
	category: AdminCategory;
	brands: AdminBrand[];
	grades: AdminGrade[];
	attributes: AdminAttribute[];
	visibleSections: Set<CatalogSection>;
	canManageCategories: boolean;
	isFirst: boolean;
	isLast: boolean;
	onEditCategory: () => void;
	onDeleteCategory: () => void;
	onMoveUp: () => void;
	onMoveDown: () => void;
	onAddBrand: () => void;
	onEditBrand: (brand: AdminBrand) => void;
	onRemoveBrand: (brand: AdminBrand) => void;
	onAddGrade: () => void;
	onEditGrade: (grade: AdminGrade) => void;
	onDeleteGrade: (grade: AdminGrade) => void;
	onAddAttribute: () => void;
	onEditAttribute: (attribute: AdminAttribute) => void;
	onDeleteAttribute: (attribute: AdminAttribute) => void;
}

export function CategoryCard({
	category,
	brands,
	grades,
	attributes,
	visibleSections,
	canManageCategories,
	isFirst,
	isLast,
	onEditCategory,
	onDeleteCategory,
	onMoveUp,
	onMoveDown,
	onAddBrand,
	onEditBrand,
	onRemoveBrand,
	onAddGrade,
	onEditGrade,
	onDeleteGrade,
	onAddAttribute,
	onEditAttribute,
	onDeleteAttribute,
}: CategoryCardProps) {
	const categoryOnly = visibleSections.size === 0;

	return (
		<article className="flex h-full flex-col gap-4 rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
			<header className="flex items-start gap-3">
				<CategoryIconBlock category={category} />
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<h2 className="truncate text-[17px] font-semibold text-[var(--color-ink-900)]">{category.label}</h2>
						{canManageCategories ? (
							<span title={category.isActive ? "Live on storefront" : "Hidden from storefront"}>
								<CatalogVisibilityToggle endpoint={`/api/categories/${category.id}`} label={category.label} isActive={category.isActive} />
							</span>
						) : (
							!category.isActive && (
								<span className="rounded-full bg-[var(--color-ink-100)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--color-ink-500)]">
									Hidden
								</span>
							)
						)}
					</div>
					{categoryOnly ? (
						<div className="mt-1.5">
							<StructuredContentFullPreview
								content={category.content}
								fallback={category.description}
								iconColor="var(--color-accent-700)"
								iconSizeClass="size-3"
								iconSize={11}
								bulletItemClassName="text-[12.5px] text-[var(--color-ink-700)]"
							/>
						</div>
					) : (
						<p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-[var(--color-ink-600)]">{category.description}</p>
					)}
					<p className="mt-1 text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-ink-400)]">slug: {category.slug}</p>
				</div>
				{canManageCategories && (
					<div className="flex items-center gap-1">
						<CardIconButton label="Move up" disabled={isFirst} onClick={onMoveUp} icon={<ChevronUp size={14} />} />
						<CardIconButton label="Move down" disabled={isLast} onClick={onMoveDown} icon={<ChevronDown size={14} />} />
						<CardIconButton label="Edit category" onClick={onEditCategory} icon={<Pencil size={14} />} />
						<CardIconButton label="Delete category" onClick={onDeleteCategory} icon={<Trash2 size={14} />} tone="danger" />
					</div>
				)}
			</header>

			{visibleSections.has("brands") && (
				<CardBlock title="Brands" onAdd={onAddBrand} addLabel="Add brand">
					{brands.length === 0 ? (
						<EmptyBlock copy="No brands yet — add one to power the filter sidebar and product card chip." />
					) : (
						<ul className="flex flex-wrap gap-1.5">
							{brands.map((brand) => (
								<li key={brand.id}>
									<span className="group inline-flex items-center gap-1 rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2 py-1 text-[12.5px] font-semibold text-[var(--color-ink-800)]">
										<button type="button" onClick={() => onEditBrand(brand)} className="hover:text-[var(--color-accent-700)]">
											{brand.name}
										</button>
										<button
											type="button"
											onClick={() => onRemoveBrand(brand)}
											aria-label={`Remove ${brand.name} from ${category.label}`}
											className="rounded-full p-0.5 text-[var(--color-ink-400)] opacity-0 transition group-hover:opacity-100 hover:bg-[var(--color-danger-100)] hover:text-[var(--color-danger-700)]"
										>
											<Trash2 size={11} />
										</button>
									</span>
								</li>
							))}
						</ul>
					)}
				</CardBlock>
			)}

			{visibleSections.has("grades") && (
				<CardBlock title="Grades" onAdd={onAddGrade} addLabel="Add grade">
					{grades.length === 0 ? (
						<EmptyBlock copy="No grades yet — required before products can attach a condition." />
					) : (
						<ul className="flex flex-col gap-1.5">
							{grades.map((grade) => (
								<li key={grade.id}>
									<button
										type="button"
										onClick={() => onEditGrade(grade)}
										className="group flex w-full items-center gap-2 rounded-md border border-transparent bg-[var(--color-canvas-deep)] px-2 py-1.5 text-left hover:border-[var(--color-accent-200)]"
									>
										<span className="inline-block size-3 shrink-0 rounded-full" style={{ backgroundColor: grade.color }} aria-hidden />
										<span className="flex-1 truncate text-[13px] font-semibold text-[var(--color-ink-900)]">{grade.label || "Untitled grade"}</span>
										<span className="truncate text-[11.5px] text-[var(--color-ink-500)]">{(grade.notes ?? "").slice(0, 60) || "No notes yet"}</span>
										<span
											role="presentation"
											onClick={(e) => {
												e.stopPropagation();
												onDeleteGrade(grade);
											}}
											className="rounded p-1 text-[var(--color-ink-400)] opacity-0 transition group-hover:opacity-100 hover:bg-[var(--color-danger-100)] hover:text-[var(--color-danger-700)]"
										>
											<Trash2 size={12} />
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</CardBlock>
			)}

			{visibleSections.has("attributes") && (
				<CardBlock title="Attributes" onAdd={onAddAttribute} addLabel="Add attribute">
					{attributes.length === 0 ? (
						<EmptyBlock copy="No attributes yet — define dimensions like Storage, RAM, or Color." />
					) : (
						<ul className="flex flex-col gap-1.5">
							{attributes.map((attribute) => (
								<li key={attribute.id}>
									<button
										type="button"
										onClick={() => onEditAttribute(attribute)}
										className="group flex w-full items-center gap-2 rounded-md border border-transparent bg-[var(--color-canvas-deep)] px-2 py-1.5 text-left hover:border-[var(--color-accent-200)]"
									>
										<Tag size={12} className="shrink-0 text-[var(--color-ink-500)]" />
										<span className="flex-1 truncate text-[13px] font-semibold text-[var(--color-ink-900)]">{attribute.label}</span>
										<span className="rounded-full bg-[var(--color-ink-100)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-ink-700)]">
											{attribute.options.length} opts
										</span>
										<span className="rounded-full bg-[var(--color-accent-100)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-accent-800)]">
											{attribute.cardPosition}
										</span>
										<span
											role="presentation"
											onClick={(e) => {
												e.stopPropagation();
												onDeleteAttribute(attribute);
											}}
											className="rounded p-1 text-[var(--color-ink-400)] opacity-0 transition group-hover:opacity-100 hover:bg-[var(--color-danger-100)] hover:text-[var(--color-danger-700)]"
										>
											<Trash2 size={12} />
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</CardBlock>
			)}
		</article>
	);
}
