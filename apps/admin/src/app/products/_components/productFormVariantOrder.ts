/** Variant draft labels and stable display ordering for the product form. */

import { compareAlphabetically, formatAttributeOptionLabel, filterAttributesForProduct, mergeProductPoolIntoAttributeOptions, type ProductAttributeConfig } from "@store/shared";

import type { AdminAttribute } from "@/types/models";

import { attributeOptionValueMatches, mergeVariantDraftAttributes } from "./productFormDrafts";
import type { DescribeVariantDraftLabelOptions, VariantDraft } from "./productFormTypes";

/** Short label for pickers (e.g. "copy images from" sibling in the same grade). */
export function describeVariantDraftLabel(draft: VariantDraft, attributes: AdminAttribute[], options?: DescribeVariantDraftLabelOptions): string {
	const merged = mergeVariantDraftAttributes(draft);
	const parts: string[] = [];
	for (const attribute of attributes) {
		if (options?.hideSingularPoolAttributes && options.productConfig) {
			const poolOptions = mergeProductPoolIntoAttributeOptions(attribute, options.productConfig);
			if (poolOptions.length <= 1) {
				continue;
			}
		}

		const raw = merged[attribute.slug];
		if (!raw) {
			continue;
		}
		const values = Array.isArray(raw) ? raw : [raw];
		for (const value of values) {
			if (!value) {
				continue;
			}
			const option = attribute.options.find((row) => row.value.toLowerCase() === value.toLowerCase());
			const label = draft.attributeDisplay?.[attribute.slug] ?? (option ? formatAttributeOptionLabel(option.label, attribute.unit) : String(value));
			parts.push(label);
		}
	}
	if (parts.length > 0) {
		return parts.slice(0, 4).join(" · ");
	}
	if (options?.hideSingularPoolAttributes && Object.keys(merged).length > 0) {
		return "Variant";
	}
	return "Unconfigured variant";
}

function variantAttributeSortKey(variant: VariantDraft, slug: string, pool: Array<{ value: string }>): string {
	const merged = mergeVariantDraftAttributes(variant);
	const raw = merged[slug];
	if (raw === undefined || raw === null || raw === "") {
		return "~";
	}

	const values = Array.isArray(raw) ? raw : [raw];
	const ranks = values
		.map((value) => {
			const index = pool.findIndex((option) => attributeOptionValueMatches(option.value, String(value)));
			return index >= 0 ? index : 99_999;
		})
		.sort((left, right) => left - right)
		.map((rank) => String(rank).padStart(5, "0"));

	return ranks.join(",");
}

/** Stable admin order: product attribute slugs, then option-pool order (matches Generate). */
export function compareVariantDraftsForDisplay(left: VariantDraft, right: VariantDraft, attributes: AdminAttribute[], productConfig: ProductAttributeConfig): number {
	const attributesBySlug = new Map(attributes.map((attribute) => [attribute.slug, attribute]));

	for (const slug of productConfig.attributeSlugs) {
		const attribute = attributesBySlug.get(slug);
		if (!attribute) {
			continue;
		}

		const pool = mergeProductPoolIntoAttributeOptions(attribute, productConfig);
		if (pool.length <= 1) {
			continue;
		}

		const leftKey = variantAttributeSortKey(left, slug, pool);
		const rightKey = variantAttributeSortKey(right, slug, pool);
		if (leftKey !== rightKey) {
			return leftKey.localeCompare(rightKey);
		}
	}

	const scoped = filterAttributesForProduct(attributes, productConfig);
	const labelOrder = compareAlphabetically(describeVariantDraftLabel(left, scoped), describeVariantDraftLabel(right, scoped));
	if (labelOrder !== 0) {
		return labelOrder;
	}

	return compareAlphabetically(left.uid, right.uid);
}

export function sortVariantDraftsForDisplay(variants: VariantDraft[], attributes: AdminAttribute[], productConfig: ProductAttributeConfig): VariantDraft[] {
	return [...variants].sort((left, right) => compareVariantDraftsForDisplay(left, right, attributes, productConfig));
}
