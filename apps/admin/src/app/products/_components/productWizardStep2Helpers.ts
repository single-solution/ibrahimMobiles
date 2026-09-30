import { buildCartesianAttributeCombinations, compareAlphabetically, isValidId, type ProductAttributeConfig, type SeoMeta } from "@store/shared";

import { apiFetch } from "@/lib/api";
import type { AdminGrade, AdminProduct } from "@/types/models";

import {
	adminVariantToDraft,
	emptyVariantDraft,
	errorsByPath,
	mergeVariantDraftAttributes,
	newVariantUid,
	validateVariantDrafts,
	variantHasErrors,
	type CategorySurface,
	type ProductValidationError,
	type VariantDraft,
} from "./productFormState";

export interface GradeSectionState {
	gradeSlug: string;
	combinations: VariantDraft[];
}

export function buildGradeSections(product: AdminProduct, grades: AdminGrade[]): GradeSectionState[] {
	const byGrade = new Map<string, VariantDraft[]>();
	for (const variant of product.variants) {
		const bucket = byGrade.get(variant.gradeSlug) ?? [];
		bucket.push(adminVariantToDraft(variant));
		byGrade.set(variant.gradeSlug, bucket);
	}

	return [...grades]
		.sort((left, right) => compareAlphabetically(left.label, right.label))
		.map((grade) => ({
			gradeSlug: grade.slug,
			combinations: byGrade.get(grade.slug) ?? [],
		}))
		.concat(
			[...byGrade.keys()]
				.filter((gradeSlug) => !grades.some((grade) => grade.slug === gradeSlug))
				.sort((left, right) => left.localeCompare(right))
				.map((gradeSlug) => ({
					gradeSlug,
					combinations: byGrade.get(gradeSlug) ?? [],
				})),
		);
}

export function combinationSignature(variant: VariantDraft): string {
	const merged = mergeVariantDraftAttributes(variant);
	const entries = Object.entries(merged)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([slug, value]) => [slug, Array.isArray(value) ? [...value].sort() : value]);
	return `${variant.gradeSlug}::${JSON.stringify(entries)}`;
}

export function attributeDisplayForCombination(config: ProductAttributeConfig, attributes: Record<string, string>): Record<string, string> {
	const display: Record<string, string> = {};
	for (const [slug, value] of Object.entries(attributes)) {
		const custom = config.attributeCustomOptions?.[slug]?.find((option) => option.value.toLowerCase() === value.toLowerCase());
		if (custom) {
			display[slug] = custom.label;
		}
	}
	return display;
}

type ValidatedVariantPayload = Extract<ReturnType<typeof validateVariantDrafts>, { ok: true }>["payload"]["variants"][number];

/**
 * Persist the edited variant set: delete removed variants, then PUT existing /
 * POST new ones in order, reload the product and best-effort regenerate SEO.
 */
export async function saveProductVariants(product: AdminProduct, drafts: VariantDraft[], payloads: ValidatedVariantPayload[]): Promise<AdminProduct> {
	const keepVariantIds = new Set(drafts.filter((row) => isValidId(row.uid)).map((row) => row.uid));
	for (const existing of product.variants) {
		if (keepVariantIds.has(existing.id)) continue;
		await apiFetch<AdminProduct>(`/api/products/${product.id}/variants/${existing.id}`, { method: "DELETE" });
	}

	const savedQuantityById = new Map(product.variants.map((existing) => [existing.id, existing.quantity] as const));
	for (let index = 0; index < payloads.length; index += 1) {
		const variant = payloads[index];
		const draftRow = drafts[index];
		const { quantity, ...rest } = variant;
		const savedQuantity = savedQuantityById.get(draftRow.uid);
		// Existing variants: only send `quantity` when the operator changed
		// it, guarded by the value we loaded, so an edit never overwrites a
		// concurrent checkout decrement (the API answers 409 on a race).
		const payload = savedQuantity === undefined ? variant : quantity === savedQuantity ? rest : { ...rest, quantity, expectedQuantity: savedQuantity };
		await (isValidId(draftRow.uid)
			? apiFetch<AdminProduct>(`/api/products/${product.id}/variants/${draftRow.uid}`, { method: "PUT", json: payload })
			: apiFetch<AdminProduct>(`/api/products/${product.id}/variants`, { method: "POST", json: payload }));
	}

	const reloadedProduct = await apiFetch<AdminProduct>(`/api/products/${product.id}`);
	try {
		const regen = await apiFetch<{ seo: SeoMeta }>(`/api/products/${product.id}/seo/regenerate`, { method: "POST" });
		if (regen.seo) {
			reloadedProduct.seo = regen.seo;
		}
	} catch {
		// Variant save succeeded; SEO regen is best-effort.
	}
	return reloadedProduct;
}

/**
 * Every attribute combination (from the product's option pools) that the
 * grade doesn't have yet, as out-of-stock drafts with no price.
 */
export function generateMissingCombinations(
	section: GradeSectionState,
	gradeSlug: string,
	attributeConfig: ProductAttributeConfig,
	productScopedAttributes: Array<{ slug: string; label: string }>,
): { ok: true; variants: VariantDraft[] } | { ok: false; level: "info" | "danger"; message: string } {
	const result = buildCartesianAttributeCombinations(attributeConfig);
	if (!result.ok) {
		const missingSlug = result.error.match(/\(missing: ([^)]+)\)/)?.[1];
		const attributeLabel = missingSlug ? (productScopedAttributes.find((row) => row.slug === missingSlug)?.label ?? missingSlug) : null;
		return {
			ok: false,
			level: "danger",
			message: missingSlug && attributeLabel ? result.error.replace(`(missing: ${missingSlug})`, `(missing: ${attributeLabel})`) : result.error,
		};
	}

	const existingSignatures = new Set(section.combinations.map((variant) => combinationSignature({ ...variant, gradeSlug })));
	const pendingCombinations = result.combinations.filter((attributes) => {
		const probe: VariantDraft = {
			...emptyVariantDraft(),
			gradeSlug,
			attributes,
		};
		return !existingSignatures.has(combinationSignature(probe));
	});

	if (pendingCombinations.length === 0) {
		return { ok: false, level: "info", message: "Every combination for this grade already exists." };
	}

	return {
		ok: true,
		variants: pendingCombinations.map((attributes) => ({
			...emptyVariantDraft(),
			uid: newVariantUid(),
			gradeSlug,
			priceRupees: 0,
			quantity: 0,
			forceOutOfStock: true,
			attributes: { ...attributes },
			attributeDisplay: attributeDisplayForCombination(attributeConfig, attributes),
			attributesMulti: {},
		})),
	};
}

export interface FlatCombinationRow {
	gradeSlug: string;
	comboIndex: number;
	variant: VariantDraft;
}

type ValidDrafts = Extract<ReturnType<typeof validateVariantDrafts>, { ok: true }>;

/**
 * Pre-save checks for the variations step: at least one variant, no duplicate
 * grade + attribute combinations, and field validation. On a field error the
 * first invalid row is returned so the caller can select it.
 */
export function checkVariantDraftsForSave(
	flatCombinations: FlatCombinationRow[],
	surface: CategorySurface,
	brandSlug: string,
	attributeConfig: ProductAttributeConfig,
): { ok: true; variants: VariantDraft[]; result: ValidDrafts } | { ok: false; message: string; errors?: ProductValidationError[]; firstInvalid?: FlatCombinationRow } {
	if (flatCombinations.length === 0) {
		return { ok: false, message: "Add at least one variant in any grade, or skip for now." };
	}

	const seen = new Set<string>();
	for (const row of flatCombinations) {
		const key = combinationSignature({ ...row.variant, gradeSlug: row.gradeSlug });
		if (seen.has(key)) {
			return { ok: false, message: "Two variants share the same grade and attributes." };
		}
		seen.add(key);
	}

	const variants = flatCombinations.map((row) => ({
		...row.variant,
		gradeSlug: row.gradeSlug,
	}));

	const result = validateVariantDrafts(variants, surface, brandSlug, attributeConfig, (index) => {
		const row = flatCombinations[index];
		return `grade.${row.gradeSlug}.combinations.${row.comboIndex}`;
	});

	if (!result.ok) {
		const nextErrorMap = errorsByPath(result.errors);
		const firstInvalid = flatCombinations.find((row) => variantHasErrors(nextErrorMap, `grade.${row.gradeSlug}.combinations.${row.comboIndex}`));
		return {
			ok: false,
			errors: result.errors,
			firstInvalid,
			message: result.errors.length === 1 ? result.errors[0].message : `${result.errors.length} fields need attention.`,
		};
	}

	return { ok: true, variants, result };
}
