/**
 * Pure URL-param helpers for the listing filter UI (active-filter badges,
 * "More filters" gating). No React — safe to import from anywhere.
 */
import { FILTER_PARAM_KEYS } from "@/lib/core/filterParams";

/** Quick count of how many filter groups are currently set. */
export function countActiveFilters(params: URLSearchParams): number {
	let activeCount = 0;
	for (const key of Object.values(FILTER_PARAM_KEYS)) {
		if (key === FILTER_PARAM_KEYS.sort || key === FILTER_PARAM_KEYS.page || key === FILTER_PARAM_KEYS.search) {
			continue;
		}
		if (params.get(key)) {
			activeCount += 1;
		}
	}
	for (const key of Array.from(params.keys())) {
		if (key.startsWith("attr.") && params.get(key)) {
			activeCount += 1;
		}
	}
	return activeCount;
}

/** Count comma-separated values for a single URL param key. */
export function countMultiParam(params: URLSearchParams, key: string): number {
	const raw = params.get(key);
	if (!raw) {
		return 0;
	}
	return raw
		.split(",")
		.map((token) => token.trim())
		.filter(Boolean).length;
}

/** Count attribute axes with at least one selected value. */
export function countActiveAttributeFilters(params: URLSearchParams): number {
	let activeCount = 0;
	for (const key of Array.from(params.keys())) {
		if (key.startsWith("attr.") && params.get(key)) {
			activeCount += 1;
		}
	}
	return activeCount;
}

/** More filters unlock after grade/brand selection, or when attrs are already set. */
export function shouldShowMoreAttributeFilters(params: URLSearchParams, categoryAttributes: Array<{ visibility?: { type?: string } }>): boolean {
	if (countActiveAttributeFilters(params) > 0) {
		return true;
	}
	if (categoryAttributes.length === 0) {
		return false;
	}
	const hasBrand = countMultiParam(params, FILTER_PARAM_KEYS.brands) > 0;
	const hasGrade = countMultiParam(params, FILTER_PARAM_KEYS.grades) > 0;
	if (hasBrand || hasGrade) {
		return true;
	}
	return categoryAttributes.some((attribute) => (attribute.visibility?.type ?? "always") === "always");
}

export function isPriceFilterActive(params: URLSearchParams): boolean {
	return Boolean(params.get(FILTER_PARAM_KEYS.minPrice) || params.get(FILTER_PARAM_KEYS.maxPrice));
}

/** Split a comma-separated URL param into trimmed, non-empty tokens. */
export function splitCsvParam(raw: string): string[] {
	return raw
		.split(",")
		.map((token) => token.trim())
		.filter(Boolean);
}

export function sameStringSet(left: readonly string[], right: readonly string[]): boolean {
	if (left.length !== right.length) return false;
	const set = new Set(left);
	for (const value of right) {
		if (!set.has(value)) return false;
	}
	return true;
}
