"use client";

import dynamic from "next/dynamic";

import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { AdminBrand, AdminGrade } from "@/types/models";

import type { DeleteIntent, DrawerKind } from "./categoriesCatalogTypes";

// Editor drawers are heavy (StructuredContentEditor, image upload, attribute
// option editor) and only render on click. Lazy chunks keep the categories
// page cold-load lean. Brand / Grade / Attribute editors are already
// conditionally mounted, so their dynamic chunk loads exactly when the
// drawer becomes visible. CategoryEditor stays mounted (isOpen toggles
// internally) so we gate it on a "has been opened" flag.
const AttributeEditor = dynamic(() => import("./AttributeEditor").then((mod) => ({ default: mod.AttributeEditor })), { ssr: false });
const BrandEditor = dynamic(() => import("./BrandEditor").then((mod) => ({ default: mod.BrandEditor })), { ssr: false });
const CategoryEditor = dynamic(() => import("./CategoryEditor").then((mod) => ({ default: mod.CategoryEditor })), { ssr: false });
const GradeEditor = dynamic(() => import("./GradeEditor").then((mod) => ({ default: mod.GradeEditor })), { ssr: false });

interface CategoriesCatalogDialogsProps {
	drawer: DrawerKind;
	categoryEditorMounted: boolean;
	closeDrawerUrl: () => void;
	brands: AdminBrand[];
	grades: AdminGrade[];
	refreshAll: () => Promise<void>;
	deleteIntent: DeleteIntent | null;
	closeDeleteUrl: () => void;
	handleConfirmDelete: () => Promise<void>;
}

export function CategoriesCatalogDialogs({
	drawer,
	categoryEditorMounted,
	closeDrawerUrl,
	brands,
	grades,
	refreshAll,
	deleteIntent,
	closeDeleteUrl,
	handleConfirmDelete,
}: CategoriesCatalogDialogsProps) {
	return (
		<>
			{categoryEditorMounted ? (
				<CategoryEditor isOpen={drawer?.kind === "category"} onClose={closeDrawerUrl} category={drawer?.kind === "category" ? drawer.category : null} onSaved={refreshAll} />
			) : null}
			{drawer?.kind === "brand" && (
				<BrandEditor
					isOpen
					onClose={closeDrawerUrl}
					category={drawer.category}
					brand={drawer.brand}
					siblings={brands.filter((row) => row.categorySlugs.includes(drawer.category.slug))}
					onSaved={refreshAll}
				/>
			)}
			{drawer?.kind === "grade" && <GradeEditor isOpen onClose={closeDrawerUrl} category={drawer.category} grade={drawer.grade} onSaved={refreshAll} />}
			{drawer?.kind === "attribute" && (
				<AttributeEditor
					isOpen
					onClose={closeDrawerUrl}
					category={drawer.category}
					attribute={drawer.attribute}
					brands={brands.filter((row) => row.categorySlugs.includes(drawer.category.slug))}
					grades={grades.filter((row) => row.categorySlug === drawer.category.slug)}
					onSaved={refreshAll}
				/>
			)}

			<ConfirmDialog
				isOpen={deleteIntent !== null}
				onCancel={closeDeleteUrl}
				onConfirm={handleConfirmDelete}
				title={deleteIntent ? `Delete "${deleteIntent.label}"?` : "Delete"}
				message={
					deleteIntent?.kind === "brand" && deleteIntent.unlinkFromCategorySlug
						? "If this brand isn't linked to any other category it will be removed entirely."
						: "This cannot be undone."
				}
				confirmLabel="Delete"
				tone="danger"
			/>
		</>
	);
}
