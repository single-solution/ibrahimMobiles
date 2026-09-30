"use client";

import { LayoutGrid, Plus } from "lucide-react";
import { Button } from "@store/ui";
import type { ProductAttributeConfig } from "@store/shared";

import { TabList } from "@/components/ui/Tabs";
import type { AdminAttribute, AdminGrade } from "@/types/models";

import { VariantCard, VariantDetailFooter } from "./VariantCard";
import { VariantSidebarTile } from "./VariantSidebarTile";
import { gradeErrorCount, variantErrorCount, variantHasErrors, type VariantDraft } from "./productFormState";
import type { GradeSectionState } from "./productWizardStep2Helpers";

interface VariantGradeWorkspaceProps {
	productName: string;
	grades: AdminGrade[];
	sections: GradeSectionState[];
	errorMap: Map<string, string>;
	attributes: AdminAttribute[];
	productScopedAttributes: AdminAttribute[];
	attributeConfig: ProductAttributeConfig;
	selectedGradeSlug: string | null;
	selectedVariantUid: string | null;
	activeVariants: VariantDraft[];
	selectedVariant: VariantDraft | undefined;
	selectedComboIndex: number;
	otherGradeErrorCount: number;
	selectGrade: (gradeSlug: string) => void;
	selectVariantUid: (uid: string) => void;
	addCombination: (gradeSlug: string) => void;
	generateCombinationsForGrade: (gradeSlug: string) => void;
	updateCombination: (gradeSlug: string, uid: string, next: VariantDraft) => void;
	removeCombination: (gradeSlug: string, uid: string) => void;
}

/** Grade tabs + variant sidebar + selected-variant editor for the variations step. */
export function VariantGradeWorkspace({
	productName,
	grades,
	sections,
	errorMap,
	attributes,
	productScopedAttributes,
	attributeConfig,
	selectedGradeSlug,
	selectedVariantUid,
	activeVariants,
	selectedVariant,
	selectedComboIndex,
	otherGradeErrorCount,
	selectGrade,
	selectVariantUid,
	addCombination,
	generateCombinationsForGrade,
	updateCombination,
	removeCombination,
}: VariantGradeWorkspaceProps) {
	return (
		<>
			<TabList
				compact
				fillWhenFew
				stretchThreshold={5}
				aria-label="Grades"
				className="shrink-0 bg-[var(--color-surface)]"
				tabs={[
					...grades.map((grade) => {
						const section = sections.find((row) => row.gradeSlug === grade.slug);
						return {
							id: grade.slug,
							label: grade.label,
							count: section?.combinations.length ?? 0,
							errorCount: gradeErrorCount(errorMap, grade.slug),
						};
					}),
					...sections
						.filter((section) => section.combinations.length > 0 && !grades.some((grade) => grade.slug === section.gradeSlug))
						.map((section) => ({
							id: section.gradeSlug,
							label: section.gradeSlug,
							count: section.combinations.length,
							errorCount: gradeErrorCount(errorMap, section.gradeSlug),
						})),
				]}
				activeId={selectedGradeSlug ?? grades[0]?.slug ?? ""}
				onChange={selectGrade}
			/>

			<div className="flex min-h-0 flex-1 flex-col sm:flex-row">
				<aside className="flex w-[17.5rem] shrink-0 flex-col border-r border-[var(--color-ink-100)] bg-[var(--color-canvas)] p-2.5 xl:w-80">
					<p className="pb-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Variants</p>
					<nav aria-label="Variants in grade" className="-mx-0.5 min-h-0 flex-1 overflow-y-auto">
						{activeVariants.length === 0 ? (
							<p className="px-1 py-2 text-[11px] text-[var(--color-ink-500)]">No variants in this grade.</p>
						) : (
							<ul className="flex flex-col gap-2">
								{activeVariants.map((variant, comboIndex) => {
									if (!selectedGradeSlug) {
										return null;
									}
									const gradeSlug = selectedGradeSlug;
									const errorPrefix = `grade.${gradeSlug}.combinations.${comboIndex}`;
									const hasErrors = variantHasErrors(errorMap, errorPrefix);
									const errorCount = variantErrorCount(errorMap, errorPrefix);
									return (
										<VariantSidebarTile
											key={variant.uid}
											variant={variant}
											attributes={productScopedAttributes}
											productConfig={attributeConfig}
											isSelected={variant.uid === selectedVariantUid}
											hasErrors={hasErrors}
											errorCount={errorCount}
											onSelect={() => selectVariantUid(variant.uid)}
											onChange={(next) => updateCombination(gradeSlug, variant.uid, next)}
										/>
									);
								})}
							</ul>
						)}
					</nav>
					<div className="mt-2 flex gap-2">
						<Button
							variant="outline"
							size="sm"
							type="button"
							className="min-w-0 flex-1 border-dashed px-2"
							leadingIcon={<LayoutGrid size={13} aria-hidden />}
							disabled={!selectedGradeSlug || productScopedAttributes.length === 0}
							onClick={() => selectedGradeSlug && generateCombinationsForGrade(selectedGradeSlug)}
						>
							Generate
						</Button>
						<Button
							variant="outline"
							size="sm"
							type="button"
							className="min-w-0 flex-1 border-dashed px-2"
							leadingIcon={<Plus size={13} aria-hidden />}
							disabled={!selectedGradeSlug}
							onClick={() => selectedGradeSlug && addCombination(selectedGradeSlug)}
						>
							New variant
						</Button>
					</div>
				</aside>

				<div className="flex min-h-0 min-w-0 flex-1 flex-col">
					{!selectedGradeSlug ? (
						<p className="p-3 text-sm text-[var(--color-ink-500)]">Select a grade above.</p>
					) : !selectedVariant ? (
						<div className="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center">
							<p className="text-sm font-semibold text-[var(--color-ink-800)]">No variant selected</p>
							<p className="mt-1 max-w-xs text-[12px] text-[var(--color-ink-500)]">
								Generate every option combination for {grades.find((row) => row.slug === selectedGradeSlug)?.label}, or add variants one at a time.
							</p>
							<div className="mt-4 flex flex-wrap items-center justify-center gap-2">
								<Button
									variant="primary"
									size="sm"
									type="button"
									leadingIcon={<LayoutGrid size={13} aria-hidden />}
									disabled={productScopedAttributes.length === 0}
									onClick={() => generateCombinationsForGrade(selectedGradeSlug)}
								>
									Generate
								</Button>
								<Button variant="outline" size="sm" type="button" leadingIcon={<Plus size={13} aria-hidden />} onClick={() => addCombination(selectedGradeSlug)}>
									Add variant
								</Button>
							</div>
						</div>
					) : (
						<>
							{otherGradeErrorCount > 0 ? (
								<div className="border-b border-[var(--color-caution-200)] bg-[var(--color-caution-50)] px-3 py-2 text-[12px] font-medium text-[var(--color-caution-900)]">
									{otherGradeErrorCount === 1
										? "1 field needs attention in another grade — check the grade tab with the red badge."
										: `${otherGradeErrorCount} fields need attention in other grades — check the grade tabs with red badges.`}
								</div>
							) : null}
							{selectedComboIndex >= 0 && variantHasErrors(errorMap, `grade.${selectedGradeSlug}.combinations.${selectedComboIndex}`) ? (
								<div className="border-b border-[var(--color-danger-200)] bg-[var(--color-danger-50)] px-3 py-2 text-[12px] font-medium text-[var(--color-danger-800)]">
									This variant has fields that need attention — check attributes, price, and stock below.
								</div>
							) : null}
							<div className="min-h-0 flex-1 overflow-y-auto p-3">
								<VariantCard
									index={selectedComboIndex}
									variant={selectedVariant}
									grades={grades}
									attributes={attributes}
									errorByPath={errorMap}
									productNameForAlt={productName}
									lockGradeSlug={selectedGradeSlug}
									errorPathPrefix={`grade.${selectedGradeSlug}.combinations.${selectedComboIndex}`}
									allowMultiAttributeSelect
									productConfig={attributeConfig}
									embedded
									onChange={(next) => updateCombination(selectedGradeSlug, selectedVariant.uid, next)}
									onRemove={() => removeCombination(selectedGradeSlug, selectedVariant.uid)}
								/>
							</div>
							<VariantDetailFooter
								variant={selectedVariant}
								errorPathPrefix={`grade.${selectedGradeSlug}.combinations.${selectedComboIndex}`}
								errorByPath={errorMap}
								onChange={(next) => updateCombination(selectedGradeSlug, selectedVariant.uid, next)}
								onRemove={() => removeCombination(selectedGradeSlug, selectedVariant.uid)}
							/>
						</>
					)}
				</div>
			</div>
		</>
	);
}
