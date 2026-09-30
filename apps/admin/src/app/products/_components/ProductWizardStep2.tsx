"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildVariantDefaultsFromProductConfig, filterAttributesForProduct } from "@store/shared";

import { ApiError } from "@/lib/api";
import { useUrlParams } from "@/lib/url/useUrlParams";
import { useToast } from "@/components/ui/Toast";
import type { ProductWizardCatalog } from "@/lib/products/loadProductWizardCatalog";
import type { AdminGrade, AdminProduct } from "@/types/models";

import { attributeConfigFromProduct } from "./productAttributeConfigState";
import { WizardEmptyHint } from "./productWizardUi";
import {
	emptyVariantDraft,
	errorsByPath,
	newVariantUid,
	sortVariantDraftsForDisplay,
	gradeErrorCount,
	type CategorySurface,
	type ProductValidationError,
	type VariantDraft,
} from "./productFormState";
import {
	buildGradeSections,
	checkVariantDraftsForSave,
	combinationSignature,
	generateMissingCombinations,
	saveProductVariants,
	type GradeSectionState,
} from "./productWizardStep2Helpers";
import { VariantGradeWorkspace } from "./VariantGradeWorkspace";
import { ProductWizardStep2Footer } from "./ProductWizardStep2Footer";

interface ProductWizardStep2Props {
	product: AdminProduct | null;
	catalog: ProductWizardCatalog;
	onClose: () => void;
	onSkip: () => void;
	onSaved: (product?: AdminProduct) => void;
	/** `wizard` = after create; `manage` = catalog row action. */
	purpose?: "wizard" | "manage";
	/** Standalone catalog drawer — Close + Save only (no wizard stepper). */
	standalone?: boolean;
	stepLabel?: string;
	onBack?: () => void;
	nextLabel?: string;
	/** Reports whether the variant drafts differ from what was last loaded/saved. */
	onDirtyChange?: (isDirty: boolean) => void;
}

/** Stable fingerprint of the editable variant drafts (unsaved-changes guard). */
function serializeSections(sections: GradeSectionState[]): string {
	return JSON.stringify(sections.map((section) => [section.gradeSlug, section.combinations]));
}

export function ProductWizardStep2({
	product,
	catalog,
	onClose,
	onSkip,
	onSaved,
	purpose = "wizard",
	stepLabel = "Step 2 of 2",
	onBack,
	nextLabel,
	standalone = false,
	onDirtyChange,
}: ProductWizardStep2Props) {
	const isManage = purpose === "manage";
	const { searchParams, replace } = useUrlParams();
	const workspaceInitProductIdRef = useRef<string | null>(null);
	const toast = useToast();
	const [sections, setSections] = useState<GradeSectionState[]>([]);
	const [selectedGradeSlug, setSelectedGradeSlug] = useState<string | null>(null);
	const [selectedVariantUid, setSelectedVariantUid] = useState<string | null>(null);
	const [errors, setErrors] = useState<ProductValidationError[]>([]);
	const [submitting, setSubmitting] = useState(false);
	/** Serialized variant drafts as last loaded/saved — the dirty baseline. */
	const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);

	const surface: CategorySurface | null = useMemo(() => {
		if (!product) return null;
		const category = catalog.categories.find((cat) => cat.slug === product.categorySlug);
		if (!category) return null;
		return {
			category,
			brands: catalog.brandsByCategory[product.categorySlug] ?? [],
			grades: catalog.gradesByCategory[product.categorySlug] ?? [],
			attributes: catalog.attributesByCategory[product.categorySlug] ?? [],
		};
	}, [product, catalog]);

	const grades = surface?.grades ?? [];
	const attributes = useMemo(() => surface?.attributes ?? [], [surface]);
	const attributeConfig = useMemo(() => (product ? attributeConfigFromProduct(product, attributes) : { attributeSlugs: [], attributeOptionPool: {} }), [product, attributes]);
	const errorMap = useMemo(() => errorsByPath(errors), [errors]);

	const totalErrorCount = errors.length;
	const otherGradeErrorCount = useMemo(() => {
		if (!selectedGradeSlug) {
			return totalErrorCount;
		}
		return Math.max(0, totalErrorCount - gradeErrorCount(errorMap, selectedGradeSlug));
	}, [errorMap, selectedGradeSlug, totalErrorCount]);

	const resolveWorkspaceSelection = useCallback((built: GradeSectionState[], categoryGrades: AdminGrade[], urlGrade: string | null, urlUid: string | null) => {
		const gradeFromUrl = urlGrade && built.some((row) => row.gradeSlug === urlGrade) ? urlGrade : null;
		const firstWithVariants = built.find((row) => row.combinations.length > 0);
		const gradeSlug = gradeFromUrl ?? firstWithVariants?.gradeSlug ?? categoryGrades[0]?.slug ?? null;
		const section = built.find((row) => row.gradeSlug === gradeSlug);
		const uidFromUrl = urlUid && section?.combinations.some((row) => row.uid === urlUid) ? urlUid : null;
		const variantUid = uidFromUrl ?? section?.combinations[0]?.uid ?? null;
		return { gradeSlug, variantUid };
	}, []);

	const syncVariantWorkspaceUrl = useCallback(
		(gradeSlug: string | null, variantUid: string | null) => {
			if (!isManage) return;
			replace(
				{
					vgrade: gradeSlug,
					vuid: variantUid,
				},
				{ historyOnly: true },
			);
		},
		[isManage, replace],
	);

	const resetWorkspace = useCallback(
		(nextProduct: AdminProduct, categoryGrades: AdminGrade[], urlGrade: string | null = null, urlUid: string | null = null) => {
			const categoryAttributes = catalog.attributesByCategory[nextProduct.categorySlug] ?? [];
			const config = attributeConfigFromProduct(nextProduct, categoryAttributes);
			const built = buildGradeSections(nextProduct, categoryGrades).map((section) => ({
				...section,
				combinations: sortVariantDraftsForDisplay(section.combinations, categoryAttributes, config),
			}));
			setSections(built);
			setSavedSnapshot(serializeSections(built));
			setErrors([]);
			const { gradeSlug, variantUid } = resolveWorkspaceSelection(built, categoryGrades, urlGrade, urlUid);
			setSelectedGradeSlug(gradeSlug);
			setSelectedVariantUid(variantUid);
			syncVariantWorkspaceUrl(gradeSlug, variantUid);
		},
		[catalog.attributesByCategory, resolveWorkspaceSelection, syncVariantWorkspaceUrl],
	);

	const sortCombinations = useCallback((combinations: VariantDraft[]) => sortVariantDraftsForDisplay(combinations, attributes, attributeConfig), [attributes, attributeConfig]);

	const flatCombinations = useMemo(() => {
		const rows: { gradeSlug: string; comboIndex: number; variant: VariantDraft }[] = [];
		for (const section of sections) {
			section.combinations.forEach((variant, comboIndex) => {
				rows.push({ gradeSlug: section.gradeSlug, comboIndex, variant });
			});
		}
		return rows;
	}, [sections]);

	const activeSection = sections.find((section) => section.gradeSlug === selectedGradeSlug);
	const activeVariants = activeSection?.combinations ?? [];
	const selectedVariant = activeVariants.find((row) => row.uid === selectedVariantUid);
	const selectedComboIndex = selectedVariant ? activeVariants.findIndex((row) => row.uid === selectedVariant.uid) : -1;

	useEffect(() => {
		if (!product) {
			workspaceInitProductIdRef.current = null;
			return;
		}
		if (workspaceInitProductIdRef.current === product.id) return;
		workspaceInitProductIdRef.current = product.id;

		const categoryGrades = catalog.gradesByCategory[product.categorySlug] ?? [];
		const urlGrade = isManage ? searchParams.get("vgrade") : null;
		const urlUid = isManage ? searchParams.get("vuid") : null;
		resetWorkspace(product, categoryGrades, urlGrade, urlUid);
		// Runs once per product id: the ref guard above makes re-runs caused by a
		// new `product` object or `searchParams` change a no-op. Local selection
		// is the source of truth after init — `historyOnly` URL updates do not
		// refresh `useSearchParams`, so selection is never mirrored back from it.
	}, [product, catalog, resetWorkspace, isManage, searchParams]);

	const isDirty = savedSnapshot !== null && serializeSections(sections) !== savedSnapshot;
	useEffect(() => {
		onDirtyChange?.(isDirty);
	}, [isDirty, onDirtyChange]);

	const selectGrade = useCallback(
		(gradeSlug: string) => {
			setSelectedGradeSlug(gradeSlug);
			const section = sections.find((row) => row.gradeSlug === gradeSlug);
			const first = section?.combinations[0];
			const uid = first?.uid ?? null;
			setSelectedVariantUid(uid);
			syncVariantWorkspaceUrl(gradeSlug, uid);
		},
		[sections, syncVariantWorkspaceUrl],
	);

	function updateSection(gradeSlug: string, updater: (section: GradeSectionState) => GradeSectionState) {
		setSections((prev) => prev.map((section) => (section.gradeSlug === gradeSlug ? updater(section) : section)));
	}

	function addCombination(gradeSlug: string) {
		const uid = newVariantUid();
		const defaults = buildVariantDefaultsFromProductConfig(attributeConfig);
		updateSection(gradeSlug, (section) => ({
			...section,
			combinations: sortCombinations([
				...section.combinations,
				{
					...emptyVariantDraft(),
					uid,
					gradeSlug,
					attributes: { ...defaults.attributes },
					attributeDisplay: defaults.attributeDisplay ?? {},
				},
			]),
		}));
		setSelectedGradeSlug(gradeSlug);
		setSelectedVariantUid(uid);
		syncVariantWorkspaceUrl(gradeSlug, uid);
	}

	function generateCombinationsForGrade(gradeSlug: string) {
		const section = sections.find((row) => row.gradeSlug === gradeSlug);
		if (!section) {
			return;
		}

		const generated = generateMissingCombinations(section, gradeSlug, attributeConfig, productScopedAttributes);
		if (!generated.ok) {
			if (generated.level === "info") {
				toast.info(generated.message);
			} else {
				toast.danger(generated.message);
			}
			return;
		}
		const newVariants = generated.variants;

		const firstNewUid = newVariants[0]?.uid ?? null;
		updateSection(gradeSlug, (row) => ({
			...row,
			combinations: sortCombinations([...row.combinations, ...newVariants]),
		}));
		setSelectedGradeSlug(gradeSlug);
		if (firstNewUid) {
			setSelectedVariantUid(firstNewUid);
			syncVariantWorkspaceUrl(gradeSlug, firstNewUid);
		}

		const gradeLabel = grades.find((row) => row.slug === gradeSlug)?.label ?? gradeSlug;
		toast.success(
			newVariants.length === 1
				? `1 combination added for ${gradeLabel} (out of stock). Set prices before saving.`
				: `${newVariants.length} combinations added for ${gradeLabel} (out of stock). Set prices before saving.`,
		);
	}

	function updateCombination(gradeSlug: string, uid: string, next: VariantDraft) {
		const section = sections.find((row) => row.gradeSlug === gradeSlug);
		const comboIndex = section?.combinations.findIndex((row) => row.uid === uid) ?? -1;
		const before = section?.combinations.find((row) => row.uid === uid);
		const beforeSignature = before ? combinationSignature({ ...before, gradeSlug }) : "";
		const afterSignature = combinationSignature({ ...next, gradeSlug });

		updateSection(gradeSlug, (row) => {
			const combinations = row.combinations.map((variant) => (variant.uid === uid ? { ...next, gradeSlug } : variant));
			return {
				...row,
				combinations: beforeSignature !== afterSignature ? sortCombinations(combinations) : combinations,
			};
		});

		if (comboIndex >= 0) {
			const errorPrefix = `grade.${gradeSlug}.combinations.${comboIndex}`;
			setErrors((prev) => prev.filter((row) => !row.path.startsWith(errorPrefix)));
		}
	}

	function removeCombination(gradeSlug: string, uid: string) {
		const section = sections.find((row) => row.gradeSlug === gradeSlug);
		if (!section) return;
		const index = section.combinations.findIndex((row) => row.uid === uid);
		const nextCombinations = section.combinations.filter((row) => row.uid !== uid);
		updateSection(gradeSlug, (row) => ({
			...row,
			combinations: sortCombinations(nextCombinations),
		}));
		if (selectedVariantUid === uid) {
			const neighbor = nextCombinations[index] ?? nextCombinations[index - 1] ?? null;
			const nextUid = neighbor?.uid ?? null;
			setSelectedVariantUid(nextUid);
			syncVariantWorkspaceUrl(gradeSlug, nextUid);
		}
	}

	function selectVariantUid(uid: string) {
		setSelectedVariantUid(uid);
		if (selectedGradeSlug) {
			syncVariantWorkspaceUrl(selectedGradeSlug, uid);
		}
	}

	function handleSkip() {
		if (submitting) return;
		onSkip();
	}

	function handleClose() {
		if (submitting) return;
		onClose();
	}

	async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = event.currentTarget;
		if (!form.reportValidity()) return;
		if (submitting || !product || !surface) return;

		const checked = checkVariantDraftsForSave(flatCombinations, surface, product.brand.slug, attributeConfig);
		if (!checked.ok) {
			if (checked.errors) {
				setErrors(checked.errors);
			}
			const firstInvalid = checked.firstInvalid;
			if (firstInvalid) {
				setSelectedGradeSlug(firstInvalid.gradeSlug);
				setSelectedVariantUid(firstInvalid.variant.uid);
				syncVariantWorkspaceUrl(firstInvalid.gradeSlug, firstInvalid.variant.uid);
				const gradeLabel = grades.find((row) => row.slug === firstInvalid.gradeSlug)?.label ?? firstInvalid.gradeSlug;
				toast.danger(`Fix the highlighted variant in ${gradeLabel ?? "another grade"}.`);
				return;
			}
			toast.danger(checked.message);
			return;
		}
		const { variants, result } = checked;

		setErrors([]);
		setSubmitting(true);
		try {
			const latest = await saveProductVariants(product, variants, result.payload.variants);
			const savedCount = result.payload.variants.length;
			toast.success(savedCount === 1 ? "1 variation saved." : `${savedCount} variations saved.`);
			const categoryGrades = catalog.gradesByCategory[product.categorySlug] ?? [];
			resetWorkspace(latest, categoryGrades, selectedGradeSlug, selectedVariantUid);
			onSaved(latest);
		} catch (error) {
			const message = error instanceof ApiError ? error.message : error instanceof Error ? error.message : "Failed to save variations.";
			toast.danger(message);
		} finally {
			setSubmitting(false);
		}
	}

	const productScopedAttributes = filterAttributesForProduct(attributes, attributeConfig);

	if (!product) {
		return null;
	}

	return (
		<>
			<form id="product-wizard-step2" onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
				{grades.length === 0 ? (
					<div className="px-6 py-5">
						<p className="text-[13px] leading-relaxed text-[var(--color-ink-600)]">
							This category has no grades yet. Define grades under{" "}
							<Link href="/categories?tab=grades" className="font-semibold underline">
								Categories → Grades
							</Link>{" "}
							or skip and add variants later.
						</p>
						<div className="mt-4">
							<WizardEmptyHint>
								Product <strong>{product.name}</strong> is saved.
							</WizardEmptyHint>
						</div>
					</div>
				) : (
					<VariantGradeWorkspace
						productName={product.name}
						grades={grades}
						sections={sections}
						errorMap={errorMap}
						attributes={attributes}
						productScopedAttributes={productScopedAttributes}
						attributeConfig={attributeConfig}
						selectedGradeSlug={selectedGradeSlug}
						selectedVariantUid={selectedVariantUid}
						activeVariants={activeVariants}
						selectedVariant={selectedVariant}
						selectedComboIndex={selectedComboIndex}
						otherGradeErrorCount={otherGradeErrorCount}
						selectGrade={selectGrade}
						selectVariantUid={selectVariantUid}
						addCombination={addCombination}
						generateCombinationsForGrade={generateCombinationsForGrade}
						updateCombination={updateCombination}
						removeCombination={removeCombination}
					/>
				)}
			</form>
			<ProductWizardStep2Footer
				standalone={standalone}
				stepLabel={stepLabel}
				isManage={isManage}
				onBack={onBack}
				nextLabel={nextLabel}
				submitting={submitting}
				onSkip={handleSkip}
				onClose={handleClose}
			/>
		</>
	);
}
