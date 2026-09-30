/**
 * Catalog snapshot copied onto each order line at placement (pure —
 * unit-tested). Invoices, the customer order page and warranty claims read
 * these instead of the live catalog, which may have changed or been deleted.
 */

import { coerceStoredImage, resolveWarrantyDays, type StoredImage } from "@store/shared";

import { humaniseSlug } from "./validation";

export interface SnapshotSourceLine {
	productDoc: { slug?: string; categorySlug: string; images?: StoredImage[] };
	variant: { gradeSlug: string; warrantyDays?: number };
}

export interface OrderItemSnapshot {
	warrantyDays: number;
	gradeSlug?: string;
	gradeLabel?: string;
	imageUrl?: string;
	productSlug?: string;
	categorySlug?: string;
}

/** `categorySlug:gradeSlug` key for the grade-label lookup map. */
export function gradeLabelKey(categorySlug: string, gradeSlug: string): string {
	return `${categorySlug}:${gradeSlug}`;
}

export function buildOrderItemSnapshot(line: SnapshotSourceLine, gradeLabels: ReadonlyMap<string, string> = new Map()): OrderItemSnapshot {
	const gradeSlug = line.variant.gradeSlug?.trim() || undefined;
	const categorySlug = line.productDoc.categorySlug?.trim() || undefined;
	const hero = coerceStoredImage(line.productDoc.images?.[0]);
	return {
		warrantyDays: resolveWarrantyDays(line.variant),
		gradeSlug,
		gradeLabel: gradeSlug ? (gradeLabels.get(gradeLabelKey(categorySlug ?? "", gradeSlug)) ?? humaniseSlug(gradeSlug)) : undefined,
		imageUrl: hero?.variants.thumb || undefined,
		productSlug: line.productDoc.slug?.trim() || undefined,
		categorySlug,
	};
}
