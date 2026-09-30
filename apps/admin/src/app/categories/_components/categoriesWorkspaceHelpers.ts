import type { AdminAttribute, AdminBrand, AdminCategory, AdminGrade } from "@/types/models";

export type CatalogSection = "brands" | "grades" | "attributes";

export const ALL_CATALOG_SECTIONS: CatalogSection[] = ["brands", "grades", "attributes"];

export function catalogEntityKey(items: { id: string }[]): string {
	return items.map((item) => item.id).join("\0");
}

export type DrawerKind =
	| { kind: "category"; category: AdminCategory | null }
	| { kind: "brand"; category: AdminCategory; brand: AdminBrand | null }
	| { kind: "grade"; category: AdminCategory; grade: AdminGrade | null }
	| {
			kind: "attribute";
			category: AdminCategory;
			attribute: AdminAttribute | null;
	  }
	| null;

export interface DeleteIntent {
	kind: "category" | "brand" | "grade" | "attribute";
	id: string;
	label: string;
	/** For brands deleted from a single category (unlink instead of full delete). */
	unlinkFromCategorySlug?: string;
}

export function getWorkspaceCopy(visibleSections: CatalogSection[]) {
	if (visibleSections.length === 0) {
		return {
			countLabel: (count: number) => `${count} categor${count === 1 ? "y" : "ies"}`,
			description: "Edit storefront category tiles — description, bullets, icon, and SEO.",
		};
	}
	if (visibleSections.length === 1 && visibleSections[0] === "brands") {
		return {
			countLabel: (count: number) => `${count} brand workspaces`,
			description: "Manage brands under their categories. Category cards only show brands on this page.",
		};
	}
	if (visibleSections.length === 1 && visibleSections[0] === "grades") {
		return {
			countLabel: (count: number) => `${count} grade workspaces`,
			description: "Manage condition grades under their categories. Brand and attribute rows are hidden here.",
		};
	}
	if (visibleSections.length === 1 && visibleSections[0] === "attributes") {
		return {
			countLabel: (count: number) => `${count} attribute workspaces`,
			description: "Manage attributes under their categories. Brand and grade rows are hidden here.",
		};
	}
	return {
		countLabel: (count: number) => `${count} categories`,
		description: "Each category owns its brands, grades, and attributes. Authoring here propagates straight to the storefront.",
	};
}
