"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Layers, Pencil, Percent, Sparkles, Tag, Trash2 } from "lucide-react";
import { classNames, isCheckoutOnlyOffer, seoScoreTone, type ActiveOffer, scheduleStateUpdate } from "@store/shared";

import { StatusPill } from "@/components/shared/StatusPill";
import { Toggle } from "@/components/ui/Toggle";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import type { AdminOffer } from "@/types/models";

import { DEFAULT_OFFER_COLOR, STATUS_META, summarizeAction, summarizeOfferScope, summarizeSchedule, summarizeWindow, type OfferStatus } from "./offersHelpers";

interface OfferCardProps {
	offer: AdminOffer;
	status: OfferStatus;
	onEdit: (step?: number) => void;
	onDelete: () => void;
	onToggled: () => void;
}

export function OfferCard({ offer, status, onEdit, onDelete, onToggled }: OfferCardProps) {
	const accent = offer.color?.trim() || DEFAULT_OFFER_COLOR;
	const background = `linear-gradient(135deg, color-mix(in srgb, ${accent} 82%, var(--color-ink-900)) 0%, color-mix(in srgb, ${accent} 48%, var(--color-ink-900)) 100%)`;
	const statusMeta = STATUS_META[status];
	const scheduleSummary = summarizeSchedule(offer.schedule);
	const conditionsLabel = summarizeOfferScope(offer.conditions ?? []);

	return (
		<article className="group flex h-full flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)] transition-all hover:-translate-y-0.5 hover:shadow-[var(--shadow-md)]">
			<div className="relative flex min-h-32 flex-col justify-between overflow-hidden p-3.5 text-white" style={{ background }}>
				<div className="relative flex items-start justify-between gap-2">
					<span className="inline-flex rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em]">{offer.badgeLabel || "Offer"}</span>
					<span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium">
						<CalendarClock size={11} />
						{summarizeWindow(offer, status)}
					</span>
				</div>
				<div className="relative space-y-0.5">
					{offer.discountLabel ? <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-white/85">{offer.discountLabel}</p> : null}
					<h3 className="line-clamp-2 text-sm font-semibold leading-tight tracking-tight">{offer.title}</h3>
				</div>
			</div>

			<div className="flex flex-1 flex-col gap-2.5 p-3.5">
				<div className="flex flex-wrap items-center gap-1.5">
					<StatusPill tone={statusMeta.tone}>{statusMeta.label}</StatusPill>
					<StatusPill tone="accent" leadingIcon={<Percent size={11} />}>
						{summarizeAction(offer.action)}
					</StatusPill>
					<StatusPill tone="neutral" leadingIcon={<Tag size={11} />}>
						{conditionsLabel}
					</StatusPill>
					{scheduleSummary ? (
						<StatusPill tone="info" leadingIcon={<CalendarClock size={11} />}>
							{scheduleSummary}
						</StatusPill>
					) : null}
					{isCheckoutOnlyOffer({ conditions: offer.conditions ?? [] } as ActiveOffer) && offer.constraints?.allowLoyaltyPoints ? (
						<StatusPill tone="neutral" leadingIcon={<Sparkles size={11} />}>
							Loyalty
						</StatusPill>
					) : null}
				</div>

				{offer.description ? <p className="line-clamp-2 text-[11.5px] leading-relaxed text-[var(--color-ink-500)]">{offer.description}</p> : null}

				<div className="mt-2 rounded bg-[var(--color-canvas)] p-2">
					<div className="flex items-center justify-between mb-1">
						<p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-ink-400)]">SEO Title</p>
						{offer.seo?.score !== undefined && (
							<span
								className={classNames(
									"rounded-full px-1.5 py-0.5 text-[9px] font-bold tabular-nums whitespace-nowrap shrink-0",
									seoScoreTone(offer.seo.score) === "success"
										? "bg-positive-100 text-positive-800"
										: seoScoreTone(offer.seo.score) === "warn"
											? "bg-caution-100 text-caution-800"
											: "bg-danger-100 text-danger-800",
								)}
								title="SEO Score"
							>
								Score: {offer.seo.score}
							</span>
						)}
					</div>
					<div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--color-ink-900)]">
						<Sparkles size={11} className="text-[var(--color-accent-600)] shrink-0" />
						<span className="truncate">{offer.seo?.title || offer.title}</span>
					</div>
					{offer.seo?.focusKeyword && (
						<div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-[var(--color-ink-500)]">
							<span className="font-semibold text-[var(--color-ink-600)]">Keyword:</span>
							<span className="truncate">{offer.seo.focusKeyword}</span>
						</div>
					)}
				</div>

				<div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--color-ink-100)] pt-3">
					<div className="flex items-center gap-1.5">
						<OfferVisibilityToggle offerId={offer.id} offerTitle={offer.title} isActive={offer.isActive} onUpdated={onToggled} />
					</div>
					<div className="flex flex-wrap items-center justify-end gap-1.5">
						<button
							onClick={() => onEdit(1)}
							className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] px-2 py-1 text-[11px] font-semibold text-[var(--color-ink-700)] transition-colors hover:bg-[var(--color-surface)]"
						>
							<Pencil size={13} aria-hidden />
							Banner
						</button>
						<button
							onClick={() => onEdit(2)}
							className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] px-2 py-1 text-[11px] font-semibold text-[var(--color-ink-700)] transition-colors hover:bg-[var(--color-surface)]"
						>
							<Layers size={13} aria-hidden />
							Rules
						</button>
						<button
							onClick={() => onEdit(3)}
							className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] px-2 py-1 text-[11px] font-semibold text-[var(--color-ink-700)] transition-colors hover:bg-[var(--color-surface)]"
						>
							<Sparkles size={13} aria-hidden />
							SEO
						</button>
						<button
							onClick={onDelete}
							title="Delete offer"
							className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--color-danger-200)] px-2 py-1 text-[11px] font-semibold text-[var(--color-danger-700)] transition-colors hover:bg-[var(--color-danger-50)]"
						>
							<Trash2 size={13} aria-hidden />
							Delete
						</button>
					</div>
				</div>
			</div>
		</article>
	);
}

function OfferVisibilityToggle({ offerId, offerTitle, isActive: initialActive, onUpdated }: { offerId: string; offerTitle: string; isActive: boolean; onUpdated: () => void }) {
	const toast = useToast();
	const [isActive, setIsActive] = useState(initialActive);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		scheduleStateUpdate(() => {
			setIsActive(initialActive);
		});
	}, [initialActive, offerId]);

	async function handleToggle() {
		const next = !isActive;
		setSaving(true);
		try {
			await apiFetch(`/api/offers/${offerId}`, {
				method: "PUT",
				json: { isActive: next },
			});
			setIsActive(next);
			toast.success(next ? `"${offerTitle}" is visible on the storefront` : `"${offerTitle}" is hidden from the storefront`);
			onUpdated();
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Failed to update offer visibility.");
		} finally {
			setSaving(false);
		}
	}

	return (
		<Toggle
			checked={isActive}
			onCheckedChange={() => void handleToggle()}
			isLoading={saving}
			aria-label={isActive ? `Disable ${offerTitle} on storefront` : `Enable ${offerTitle} on storefront`}
		/>
	);
}
