/** Draft factories, API-to-draft conversion, and attribute value helpers for the product form. */

import { DEFAULT_VARIANT_WARRANTY_DAYS } from "@store/shared";

import type { AdminVariant } from "@/types/models";

import type { ProductDraft, VariantAttributesMap, VariantDraft } from "./productFormTypes";

let variantCounter = 0;
export function newVariantUid(): string {
	variantCounter += 1;
	return `v-${Date.now().toString(36)}-${variantCounter}`;
}

export function emptyDraft(): ProductDraft {
	return {
		categorySlug: "",
		brandSlug: "",
		name: "",
		seo: {},
		variants: [],
		images: [],
	};
}

export function emptyVariantDraft(): VariantDraft {
	return {
		uid: newVariantUid(),
		gradeSlug: "",
		priceRupees: 0,
		quantity: 1,
		forceOutOfStock: false,
		warrantyDays: DEFAULT_VARIANT_WARRANTY_DAYS,
		costRupees: null,
		attributes: {},
		attributeDisplay: {},
		attributesMulti: {},
	};
}

export function mergeVariantDraftAttributes(draft: VariantDraft): VariantAttributesMap {
	const merged: VariantAttributesMap = { ...draft.attributes };
	for (const [slug, values] of Object.entries(draft.attributesMulti ?? {})) {
		if (values.length > 0) {
			merged[slug] = values.length === 1 ? values[0] : [...values];
		}
	}
	return merged;
}

/** Selected option values for one attribute (single + multi-select). */
export function attributeValuesOnDraft(draft: VariantDraft, slug: string): string[] {
	const multi = draft.attributesMulti?.[slug];
	if (multi && multi.length > 0) {
		return multi;
	}
	const single = draft.attributes[slug];
	return single ? [single] : [];
}

export function attributeOptionValueMatches(left: string, right: string): boolean {
	return left.toLowerCase() === right.toLowerCase();
}

export function attributeValuesInclude(values: string[], candidate: string): boolean {
	const target = candidate.toLowerCase();
	return values.some((entry) => entry.toLowerCase() === target);
}

export function attributeValuesWithout(values: string[], candidate: string): string[] {
	const target = candidate.toLowerCase();
	return values.filter((entry) => entry.toLowerCase() !== target);
}

export function resolveCanonicalAttributeOptionValue(options: Array<{ value: string }>, value: string): string {
	const match = options.find((option) => attributeOptionValueMatches(option.value, value));
	return match?.value ?? value.trim().toLowerCase();
}

export function canonicalizeSelectedOptionKeys(options: Array<{ value: string }>, values: string[]): string[] {
	const seen = new Set<string>();
	const canonical: string[] = [];
	for (const value of values) {
		const resolved = resolveCanonicalAttributeOptionValue(options, value);
		const key = resolved.toLowerCase();
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		canonical.push(resolved);
	}
	return canonical;
}

export function adminVariantToDraft(variant: AdminVariant): VariantDraft {
	const attributes: Record<string, string> = {};
	const attributesMulti: Record<string, string[]> = {};

	for (const [slug, raw] of Object.entries(variant.attributes ?? {})) {
		if (Array.isArray(raw)) {
			if (raw.length === 1) {
				attributes[slug] = raw[0];
			} else if (raw.length > 1) {
				attributesMulti[slug] = [...raw];
			}
			continue;
		}
		if (typeof raw === "string" && raw.length > 0) {
			attributes[slug] = raw;
		}
	}

	return {
		uid: variant.id,
		gradeSlug: variant.gradeSlug,
		priceRupees: variant.priceRupees,
		quantity: variant.quantity,
		forceOutOfStock: variant.forceOutOfStock ?? false,
		warrantyDays: variant.warrantyDays ?? null,
		costRupees: variant.costRupees ?? null,
		attributes,
		attributesMulti,
		attributeDisplay: variant.attributeDisplay ? { ...variant.attributeDisplay } : {},
	};
}
