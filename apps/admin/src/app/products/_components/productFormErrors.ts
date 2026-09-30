/** Helpers for indexing and counting product form validation errors by path. */

import type { ProductValidationError } from "./productFormTypes";

export function errorsByPath(errors: ProductValidationError[]) {
	const map = new Map<string, string>();
	for (const error of errors) {
		if (!map.has(error.path)) {
			map.set(error.path, error.message);
		}
	}
	return map;
}

/** Whether any validation error belongs to one variant draft path prefix. */
export function variantHasErrors(errorByPath: Map<string, string>, pathPrefix: string): boolean {
	for (const path of errorByPath.keys()) {
		if (path === pathPrefix || path.startsWith(`${pathPrefix}.`)) {
			return true;
		}
	}
	return false;
}

export function variantErrorCount(errorByPath: Map<string, string>, pathPrefix: string): number {
	let count = 0;
	for (const path of errorByPath.keys()) {
		if (path === pathPrefix || path.startsWith(`${pathPrefix}.`)) {
			count += 1;
		}
	}
	return count;
}

export function gradeErrorCount(errorByPath: Map<string, string>, gradeSlug: string): number {
	const prefix = `grade.${gradeSlug}.combinations.`;
	let count = 0;
	for (const path of errorByPath.keys()) {
		if (path.startsWith(prefix)) {
			count += 1;
		}
	}
	return count;
}

export function gradeHasErrors(errorByPath: Map<string, string>, gradeSlug: string): boolean {
	return gradeErrorCount(errorByPath, gradeSlug) > 0;
}
