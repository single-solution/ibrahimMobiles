import { ChevronRight, Trash2 } from "lucide-react";
import { ScenarioStepPicker } from "./ScenarioStepPicker";
import type { OfferCondition } from "@store/shared";
import type { AdminCategory, AdminBrand, AdminGrade, AdminAttribute, AdminProductSummary } from "@/types/models";

interface OfferCatalogScenarioCardProps {
	scenario: OfferCondition;
	scenarioIndex: number;
	canRemoveScenario: boolean;
	categories: AdminCategory[];
	brands: AdminBrand[];
	grades: AdminGrade[];
	products: AdminProductSummary[];
	attributes: AdminAttribute[];
	onRemoveScenario: (index: number) => void;
	updateScenario: (index: number, type: OfferCondition["type"], values: unknown) => void;
	isProductOptionBlocked: (scenarioIndex: number, product: AdminProductSummary) => boolean;
	trySelectProduct: (scenarioIndex: number, product: AdminProductSummary, nextValue: string) => void;
}

export function OfferCatalogScenarioCard({
	scenario,
	scenarioIndex,
	canRemoveScenario,
	categories,
	brands,
	grades,
	products,
	attributes,
	onRemoveScenario,
	updateScenario,
	isProductOptionBlocked,
	trySelectProduct,
}: OfferCatalogScenarioCardProps) {
	const subConditions = Array.isArray(scenario.value) ? scenario.value : [];
	const getVals = (t: string) => subConditions.find((c: OfferCondition) => c.type === t)?.value || [];

	const selectedCategorySlugs = getVals("categories") as string[];
	const selectedGradeSlugs = getVals("grades") as string[];
	const selectedBrandSlugs = getVals("brands") as string[];
	const selectedProductIds = getVals("products") as string[];
	const selectedAttribute = subConditions.find((c: OfferCondition) => c.type === "attributes")?.value as { slug: string; value: string } | undefined;

	const showBrandGrade = selectedCategorySlugs.length > 0;
	const showProduct = showBrandGrade;
	const showAttribute = showProduct && selectedProductIds.length > 0;

	return (
		<div className="relative space-y-4 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4">
			<div className="flex items-center justify-between border-b border-[var(--color-ink-200)] pb-3">
				<h4 className="text-[13px] font-bold text-[var(--color-ink-900)]">Scenario {scenarioIndex + 1}</h4>
				{canRemoveScenario ? (
					<button type="button" onClick={() => onRemoveScenario(scenarioIndex)} className="text-[var(--color-ink-400)] hover:text-danger-500" aria-label="Remove scenario">
						<Trash2 size={16} />
					</button>
				) : null}
			</div>

			<div className="flex w-full items-end gap-2 overflow-x-auto pb-2 scroll-smooth">
				<ScenarioStepPicker
					label="Category"
					options={categories.map((category) => ({
						label: category.label || category.slug,
						value: category.slug,
					}))}
					value={selectedCategorySlugs[0] || ""}
					onChange={(nextValue) => {
						if (!nextValue) {
							return;
						}
						updateScenario(scenarioIndex, "categories", [nextValue]);
					}}
					placeholder="Select category"
				/>

				{showBrandGrade ? (
					<>
						<ChevronRight size={16} aria-hidden className="mb-2 shrink-0 text-[var(--color-ink-300)]" />
						<div className="flex shrink-0 flex-col gap-2">
							<ScenarioStepPicker
								label="Grade"
								optional
								options={(selectedCategorySlugs.length > 0 ? grades.filter((grade) => selectedCategorySlugs.includes(grade.categorySlug)) : grades).map((grade) => ({
									label: grade.label,
									value: grade.slug,
								}))}
								value={selectedGradeSlugs[0] || ""}
								onChange={(nextValue) => updateScenario(scenarioIndex, "grades", nextValue ? [nextValue] : [])}
								placeholder="Any grade"
							/>
							<ScenarioStepPicker
								label="Brand"
								optional
								options={(selectedCategorySlugs.length > 0 ? brands.filter((brand) => brand.categorySlugs.some((slug) => selectedCategorySlugs.includes(slug))) : brands).map(
									(brand) => ({ label: brand.name, value: brand.slug }),
								)}
								value={selectedBrandSlugs[0] || ""}
								onChange={(nextValue) => updateScenario(scenarioIndex, "brands", nextValue ? [nextValue] : [])}
								placeholder="Any brand"
							/>
						</div>
					</>
				) : null}

				{showProduct ? (
					<>
						<ChevronRight size={16} aria-hidden className="mb-2 shrink-0 text-[var(--color-ink-300)]" />
						<ScenarioStepPicker
							label="Product"
							optional
							options={products
								.filter((product) => {
									if (selectedCategorySlugs.length > 0 && !selectedCategorySlugs.includes(product.categorySlug)) {
										return false;
									}
									if (selectedBrandSlugs.length > 0 && !selectedBrandSlugs.includes(product.brand.slug)) {
										return false;
									}
									return true;
								})
								.map((product) => {
									const blocked = isProductOptionBlocked(scenarioIndex, product);
									return {
										label: blocked ? `${product.name} (in another offer)` : product.name,
										value: product.id,
									};
								})}
							value={selectedProductIds[0] || ""}
							onChange={(nextValue) => {
								const product = products.find((row) => row.id === nextValue);
								if (!nextValue || !product) {
									updateScenario(scenarioIndex, "products", []);
									return;
								}
								trySelectProduct(scenarioIndex, product, nextValue);
							}}
							placeholder="Any product"
						/>
					</>
				) : null}

				{showAttribute ? (
					<>
						<ChevronRight size={16} aria-hidden className="mb-2 shrink-0 text-[var(--color-ink-300)]" />
						<div className="flex shrink-0 flex-col gap-2">
							<ScenarioStepPicker
								label="Variant"
								optional
								options={(selectedCategorySlugs.length > 0 ? attributes.filter((attribute) => selectedCategorySlugs.includes(attribute.categorySlug)) : attributes).map(
									(attribute) => ({ label: attribute.label, value: attribute.slug }),
								)}
								value={selectedAttribute?.slug ?? ""}
								onChange={(slug) => updateScenario(scenarioIndex, "attributes", slug ? { slug, value: "" } : null)}
								placeholder="Any variant"
							/>
							{selectedAttribute?.slug ? (
								<ScenarioStepPicker
									label="Variant value"
									optional
									options={
										attributes
											.find((attribute) => attribute.slug === selectedAttribute.slug)
											?.options.map((option) => ({
												label: option.label,
												value: option.value,
											})) ?? []
									}
									value={selectedAttribute.value ?? ""}
									onChange={(nextValue) =>
										updateScenario(scenarioIndex, "attributes", {
											slug: selectedAttribute.slug,
											value: nextValue,
										})
									}
									placeholder="Any value"
								/>
							) : null}
						</div>
					</>
				) : null}
			</div>
		</div>
	);
}
