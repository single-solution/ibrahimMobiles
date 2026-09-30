"use client";

import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, PlayCircle, Truck } from "lucide-react";
import { parseCourierList, resolveOrderTracking, toYouTubeEmbedUrl } from "@store/shared";
import { useStoreSettings } from "@store/ui";

import { Card } from "@/components/ui/Card";
import type { Order } from "@/lib/core/orderSerializer";

const COPY_FEEDBACK_MS = 1_500;

/** True when the order has anything worth showing in the Tracking card. */
export function hasOrderTracking(order: Pick<Order, "courier" | "trackingNumber" | "trackingNote" | "dispatchVideoUrl">): boolean {
	return Boolean(order.courier || order.trackingNumber || order.trackingNote?.trim() || order.dispatchVideoUrl?.trim());
}

/** Courier, tracking number + link, staff tracking note and the dispatch (packing) video. */
export function OrderTrackingCard({ order }: { order: Order }) {
	const { couriersJson } = useStoreSettings();
	const tracking = useMemo(() => resolveOrderTracking(parseCourierList(couriersJson), order.courier, order.trackingNumber), [couriersJson, order.courier, order.trackingNumber]);
	const [isCopied, setIsCopied] = useState(false);
	const videoUrl = order.dispatchVideoUrl?.trim() ?? "";
	const youTubeEmbed = videoUrl ? toYouTubeEmbedUrl(videoUrl) : null;

	async function copyTrackingNumber() {
		if (!tracking.trackingNumber) {
			return;
		}
		try {
			await navigator.clipboard.writeText(tracking.trackingNumber);
			setIsCopied(true);
			window.setTimeout(() => setIsCopied(false), COPY_FEEDBACK_MS);
		} catch {
			// Clipboard blocked (insecure context / permissions) — the number stays visible to copy by hand.
		}
	}

	return (
		<Card className="overflow-hidden">
			<p className="border-b border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/60 px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)] md:px-5">
				Tracking
			</p>
			<div className="space-y-3 p-4 md:p-5">
				{tracking.courierName || tracking.trackingNumber ? (
					<div className="flex items-start gap-3">
						<span className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-md)] bg-[var(--color-accent-100)] text-[var(--color-accent-700)]">
							<Truck size={15} />
						</span>
						<div className="min-w-0 flex-1">
							{tracking.courierName ? <p className="text-[13.5px] font-semibold text-[var(--color-ink-900)]">{tracking.courierName}</p> : null}
							{tracking.trackingNumber ? (
								<div className="mt-0.5 flex flex-wrap items-center gap-2">
									<span className="font-mono text-[13px] text-[var(--color-ink-800)]">{tracking.trackingNumber}</span>
									<button
										type="button"
										onClick={() => void copyTrackingNumber()}
										className="tap inline-flex items-center gap-1 rounded-full border border-[var(--color-ink-200)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-ink-600)] hover:text-[var(--color-ink-900)]"
										aria-label="Copy tracking number"
									>
										{isCopied ? <Check size={11} /> : <Copy size={11} />}
										{isCopied ? "Copied" : "Copy"}
									</button>
								</div>
							) : null}
						</div>
					</div>
				) : null}
				{tracking.trackingUrl ? (
					<a
						href={tracking.trackingUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="tap inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] py-2.5 text-[13px] font-semibold text-[var(--color-ink-900)] hover:bg-[var(--color-canvas-deep)]"
					>
						<ExternalLink size={14} />
						Track parcel{tracking.courierName ? ` on ${tracking.courierName}` : ""}
					</a>
				) : null}
				{order.trackingNote?.trim() ? <p className="max-w-prose text-[12.5px] leading-snug text-[var(--color-ink-600)]">{order.trackingNote.trim()}</p> : null}
				{videoUrl ? (
					<div>
						<p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-[var(--color-ink-800)]">
							<PlayCircle size={13} />
							Packing video of your order
						</p>
						{youTubeEmbed ? (
							<div className="aspect-video overflow-hidden rounded-[var(--radius-md)] bg-[var(--color-canvas-deep)]">
								<iframe
									src={youTubeEmbed}
									title="Packing video"
									className="size-full"
									loading="lazy"
									allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
									allowFullScreen
								/>
							</div>
						) : (
							<video src={videoUrl} controls preload="metadata" playsInline className="w-full rounded-[var(--radius-md)] bg-[var(--color-canvas-deep)]" />
						)}
					</div>
				) : null}
			</div>
		</Card>
	);
}
