"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Printer, MessageCircle } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusPill } from "@/components/shared/StatusPill";
import { VideoUpload } from "@/components/shared/uploads/VideoUpload";
import { useToast } from "@/components/ui/Toast";
import { WorkspaceDetailHeader } from "@/components/shared/workspaceUi";
import { apiFetch } from "@/lib/api";
import { getPaymentMethodLabel, isLoyaltyEarnCredited, STORE_TIME_ZONE, STORE_LOCALE } from "@store/shared";
import { Button, ButtonLink } from "@store/ui";
import type { AdminOrder, AdminOrderEditPayload, AdminActivityEntry } from "@/types/models";
import { OrderEditModal } from "./OrderEditModal";
import { BankTransferConfirmPanel } from "./BankTransferConfirmPanel";
import { OrderActivityTimeline, OrderLineItemsSection } from "./OrderDetailSections";
import { OrderStatusStepper } from "./OrderStatusStepper";
import { STATUS_LABELS, STATUS_TONE } from "./ordersCatalogConstants";
import { formatOrderAddressLine, LEGACY_CITY_PLACEHOLDER } from "@/lib/orders/formatOrderAddress";

export function OrderDetailPanel({ orderId, onBack, canUpdate }: { orderId: string; onBack: () => void; canUpdate: boolean }) {
	const router = useRouter();
	const toast = useToast();
	const [order, setOrder] = useState<AdminOrder | null>(null);
	const [activity, setActivity] = useState<AdminActivityEntry[]>([]);
	const [status, setStatus] = useState("");
	const [dispatchVideoUrl, setDispatchVideoUrl] = useState("");

	const [isEditing, setIsEditing] = useState(false);
	const [isSavingStatus, setIsSavingStatus] = useState(false);
	const [isSavingEdit, setIsSavingEdit] = useState(false);

	const [confirmCancel, setConfirmCancel] = useState(false);

	const reloadActivity = useCallback(async (id: string) => {
		try {
			const res = await apiFetch<{ items: AdminActivityEntry[]; total: number }>(`/api/activity?resourceType=order&resourceId=${id}&limit=50`);
			setActivity(res.items);
		} catch {
			// Intentionally best-effort: the activity timeline is auxiliary; keep the last list.
		}
	}, []);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			try {
				const [fetchedOrder, fetchedActivity] = await Promise.all([
					apiFetch<AdminOrder>(`/api/orders/${orderId}`),
					apiFetch<{ items: AdminActivityEntry[]; total: number }>(`/api/activity?resourceType=order&resourceId=${orderId}&limit=50`).catch(() => ({ items: [], total: 0 })), // best-effort timeline
				]);
				if (cancelled) return;
				setOrder(fetchedOrder);
				setActivity(fetchedActivity?.items ?? []);
				setStatus(fetchedOrder?.status ?? "");
				setDispatchVideoUrl(fetchedOrder?.dispatchVideoUrl ?? "");
			} catch (error) {
				if (!cancelled) {
					toast.danger(error instanceof Error ? error.message : "Failed to load order");
					onBack();
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [orderId, onBack, toast]);

	async function handleStatusChange(newStatus: string) {
		if (!order) return;
		if (newStatus === "packed" && !dispatchVideoUrl.trim()) {
			setStatus("packed");
			toast.info("Please enter a dispatch video URL below to complete packing.");
			return;
		}

		setIsSavingStatus(true);
		const prevStatus = status;
		setStatus(newStatus);

		try {
			const updated = await apiFetch<AdminOrder>(`/api/orders/${order.id}`, {
				method: "PUT",
				json: { status: newStatus },
			});
			setOrder(updated);
			void reloadActivity(order.id);
			toast.success("Order status updated");
			router.refresh();
		} catch (error) {
			setStatus(prevStatus);
			toast.danger(error instanceof Error ? error.message : "Failed to update status");
		} finally {
			setIsSavingStatus(false);
		}
	}

	async function handleDispatchVideoSave(url: string) {
		setDispatchVideoUrl(url);
		if (!url.trim() || !order) return;

		setIsSavingStatus(true);
		try {
			const updated = await apiFetch<AdminOrder>(`/api/orders/${order.id}`, {
				method: "PUT",
				json: {
					status: "packed",
					dispatchVideoUrl: url,
				},
			});
			setOrder(updated);
			setStatus("packed");
			void reloadActivity(order.id);
			toast.success("Dispatch video saved and order packed");
			router.refresh();
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to save video");
		} finally {
			setIsSavingStatus(false);
		}
	}

	async function handleEditSave(payload: AdminOrderEditPayload) {
		if (!order || isSavingEdit) return;
		setIsSavingEdit(true);
		try {
			const updated = await apiFetch<AdminOrder>(`/api/orders/${order.id}`, {
				method: "PUT",
				json: { ...payload, status },
			});
			setOrder(updated);
			setIsEditing(false);
			void reloadActivity(order.id);
			toast.success("Order details updated");
			router.refresh();
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to update order");
			throw error;
		} finally {
			setIsSavingEdit(false);
		}
	}

	if (!order) {
		return <div className="flex flex-1 items-center justify-center text-sm text-[var(--color-ink-500)]">Loading order…</div>;
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col relative">
			{!canUpdate ? (
				<p className="border-b border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)] px-3 py-2 text-center text-[11px] text-[var(--color-ink-600)]">
					Read-only — you can view orders but not change status.
				</p>
			) : null}
			<WorkspaceDetailHeader
				onBack={onBack}
				backLabel="Back to orders"
				title={order.orderNumber}
				subtitle={`${new Date(order.placedAt).toLocaleString(STORE_LOCALE, { timeZone: STORE_TIME_ZONE })} · ${getPaymentMethodLabel(order.payment)} · ${order.delivery}`}
				badge={<StatusPill tone={STATUS_TONE[order.status] ?? "neutral"}>{STATUS_LABELS[order.status] ?? order.status}</StatusPill>}
			/>

			<div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-5">
				<div className="space-y-5">
					<section className="grid gap-4 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
						<OrderStatusStepper status={status} onChange={handleStatusChange} disabled={!canUpdate || isSavingStatus} />

						{status === "packed" && (
							<VideoUpload
								value={dispatchVideoUrl}
								onChange={handleDispatchVideoSave}
								subjectKind="orders"
								subjectId={`dispatch-${order.id}`}
								label="Dispatch video"
								hint="Upload or paste a YouTube URL of the order being packed. Saving updates the order."
							/>
						)}
					</section>

					{order.payment === "bank-transfer" && order.status === "pending-payment" ? (
						<BankTransferConfirmPanel orderNumber={order.orderNumber} totalRupees={order.totals.totalRupees} bankTransferDetails={order.bankTransferDetails} />
					) : null}

					<section className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4 sm:grid-cols-2 relative">
						<div className="absolute top-4 right-4">
							{canUpdate && order.status === "pending-payment" ? (
								<Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
									Edit order
								</Button>
							) : null}
						</div>
						<div>
							<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Customer</p>
							<p className="mt-1 text-sm font-semibold text-[var(--color-ink-900)]">{order.customer.name}</p>
							<p className="text-xs text-[var(--color-ink-600)]">
								{[order.customer.city, order.customer.phoneNumber].filter((part) => part && part.trim() !== LEGACY_CITY_PLACEHOLDER).join(" · ")}
							</p>
						</div>
						<div>
							<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Loyalty</p>
							<p className="mt-1 text-sm text-[var(--color-ink-800)]">
								{order.pointsEarned > 0
									? isLoyaltyEarnCredited(order.status)
										? `+${order.pointsEarned} earned`
										: `+${order.pointsEarned} when delivered`
									: "No points on this order"}
								{order.pointsRedeemed > 0 ? ` · ${order.pointsRedeemed} redeemed` : ""}
							</p>
						</div>
					</section>

					{order.address ? (
						<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
							<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)] mb-3">Delivery address</p>
							<p className="text-sm font-medium text-[var(--color-ink-900)]">
								{order.address?.recipientName} · {order.address?.phoneNumber}
							</p>
							<p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-600)]">{formatOrderAddressLine(order.address)}</p>
						</section>
					) : null}

					<OrderLineItemsSection order={order} />

					{activity.length > 0 ? <OrderActivityTimeline activity={activity} /> : null}
				</div>
			</div>

			<footer className="shrink-0 border-t border-[var(--color-ink-100)] bg-[var(--color-surface)] px-4 py-3">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex flex-wrap items-center gap-1.5">
						{canUpdate ? (
							<Button
								variant="outline"
								size="sm"
								leadingIcon={<Printer size={12} />}
								onClick={() => window.open(`/orders/${order.id}/invoice`, "_blank")}
								title="Print professional invoice"
							>
								Print invoice
							</Button>
						) : null}
						<Button
							variant="outline"
							size="sm"
							leadingIcon={<MessageCircle size={12} />}
							onClick={() => {
								const num = order.customer.phoneNumber.replace(/\D/g, "");
								const waNum = num.startsWith("0") ? "92" + num.slice(1) : num;
								window.open(`https://wa.me/${waNum}`, "_blank");
							}}
						>
							WhatsApp Customer
						</Button>
						{order.customer.id ? (
							<ButtonLink variant="outline" size="sm" href={`/customers?customer=${order.customer.id}`}>
								View customer
							</ButtonLink>
						) : null}
					</div>
					{canUpdate && !["cancelled", "refunded", "returned", "delivered"].includes(order.status) ? (
						<Button variant="danger" size="sm" type="button" onClick={() => setConfirmCancel(true)} isLoading={isSavingStatus} leadingIcon={<Trash2 size={12} />}>
							Cancel order
						</Button>
					) : null}
				</div>
			</footer>

			{isEditing && (
				<OrderEditModal
					isOpen={isEditing}
					onClose={() => setIsEditing(false)}
					order={order}
					onSave={async (payload) => {
						await handleEditSave(payload);
					}}
					isSaving={isSavingEdit}
				/>
			)}

			<ConfirmDialog
				isOpen={confirmCancel}
				title="Cancel order?"
				message={
					<>
						Cancel <strong>{order.orderNumber}</strong>? Reserved stock will be released and loyalty points will be reversed.
					</>
				}
				tone="danger"
				confirmLabel="Cancel order"
				onConfirm={() => {
					setConfirmCancel(false);
					void handleStatusChange("cancelled");
				}}
				onCancel={() => setConfirmCancel(false)}
			/>
		</div>
	);
}
