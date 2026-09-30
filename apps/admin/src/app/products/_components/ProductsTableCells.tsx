"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { classNames, scheduleStateUpdate } from "@store/shared";

import { Toggle } from "@/components/ui/Toggle";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import { getInitials } from "@/lib/initials";
import type { AdminProductSummary } from "@/types/models";

export function ProductVisibilityToggle({
	productId,
	productName,
	isActive: initialActive,
	onUpdated,
}: {
	productId: string;
	productName: string;
	isActive: boolean;
	onUpdated: (productId: string, isActive: boolean) => void;
}) {
	const toast = useToast();
	const [isActive, setIsActive] = useState(initialActive);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		scheduleStateUpdate(() => {
			setIsActive(initialActive);
		});
	}, [initialActive, productId]);

	async function handleToggle() {
		const next = !isActive;
		setSaving(true);
		try {
			await apiFetch(`/api/products/${productId}`, {
				method: "PUT",
				json: { isActive: next },
			});
			setIsActive(next);
			toast.success(next ? `"${productName}" is visible on the storefront` : `"${productName}" is hidden from the storefront`);
			onUpdated(productId, next);
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Failed to update product visibility.");
		} finally {
			setSaving(false);
		}
	}

	return (
		<Toggle
			checked={isActive}
			onCheckedChange={() => void handleToggle()}
			isLoading={saving}
			aria-label={isActive ? `Disable ${productName} on storefront` : `Enable ${productName} on storefront`}
		/>
	);
}

export function ProductThumb({ product }: { product: AdminProductSummary }) {
	if (product.heroImage) {
		return (
			<Image
				src={product.heroImage.variants.thumb}
				alt={product.heroImage.alt || product.name}
				width={32}
				height={32}
				className="size-8 shrink-0 rounded-[var(--radius-md)] object-cover"
			/>
		);
	}
	return (
		<span className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-md)] bg-[var(--color-canvas-deep)] text-[9px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">
			{getInitials(product.brand.name || product.name)}
		</span>
	);
}

/**
 * Inline single-row flag for the products table — small enough that
 * Featured + Disabled markers can sit next to the product name without
 * pushing the row to wrap. Icon-only at this size; the readable label
 * lives in `title` for screen readers and hover.
 */
export function ProductFlagBadge({ label, tone, children }: { label: string; tone: "dark" | "warn"; children: ReactNode }) {
	return (
		<span
			title={label}
			aria-label={label}
			className={classNames(
				"inline-grid size-4 shrink-0 place-items-center rounded-[var(--radius-sm)]",
				tone === "dark" ? "bg-[var(--color-ink-900)] text-white" : "bg-caution-100 text-caution-800",
			)}
		>
			{children}
		</span>
	);
}

export function ProductStockCell({ product }: { product: AdminProductSummary }) {
	if (product.variantCount === 0) {
		return <span className="whitespace-nowrap text-[11px] text-[var(--color-ink-400)]">No variants</span>;
	}
	return (
		<div className="flex flex-col items-center">
			<span className="whitespace-nowrap text-xs font-semibold tabular-nums text-[var(--color-ink-900)]">{product.totalStockQuantity} items</span>
			<span className="whitespace-nowrap text-[10px] text-[var(--color-ink-500)]">
				in {product.inStockCount} of {product.variantCount} variants
			</span>
		</div>
	);
}
