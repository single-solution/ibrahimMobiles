"use client";

import { useCallback, useEffect, useState } from "react";

import type { UrlParamPatch } from "@/lib/url/useUrlParams";

import { parseProductPanel, type ProductPanel } from "./productsCatalogFilters";
import { scheduleStateUpdate } from "@store/shared";

/**
 * URL-synced state for the product edit drawer (`?product=&panel=`), shared
 * by the products workspace.
 */
export function useProductEditPanelUrl(canUpdate: boolean, searchParams: URLSearchParams, replace: (patch: UrlParamPatch) => void) {
	const [editState, setEditState] = useState<{
		productId: string;
		panel: ProductPanel;
	} | null>(null);
	// Once a drawer has been opened we keep it mounted so its close
	// animation runs and the dynamic chunk stays cached. Initial render
	// never mounts either drawer, so its bundle stays out of the cold
	// load until the operator actually clicks Edit.
	const [editDrawerMounted, setEditDrawerMounted] = useState(false);
	const openEdit = useCallback(
		(id: string, panel: ProductPanel) => {
			setEditState({ productId: id, panel });
			setEditDrawerMounted(true);
			replace({
				product: id,
				panel,
				vgrade: null,
				vuid: null,
			});
		},
		[replace],
	);

	const closePanels = useCallback(() => {
		setEditState(null);
		replace({
			product: null,
			panel: null,
			vgrade: null,
			vuid: null,
		});
	}, [replace]);

	useEffect(() => {
		const productId = searchParams.get("product");
		const panel = parseProductPanel(searchParams.get("panel"));
		scheduleStateUpdate(() => {
			if (!productId || !panel) {
				setEditState(null);
				return;
			}
			if (!canUpdate) {
				setEditState(null);
				replace({ product: productId, panel: null, vgrade: null, vuid: null });
				return;
			}
			setEditState({ productId, panel });
			setEditDrawerMounted(true);
		});
	}, [canUpdate, replace, searchParams]);

	const clearEditState = useCallback(() => setEditState(null), []);

	return { editState, editDrawerMounted, openEdit, closePanels, clearEditState };
}
