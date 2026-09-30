import {
	extractOfferScenarios,
	formatPrice,
	formatRelativeDate,
	getPaymentMethodLabel,
	isCheckoutOnlyOffer,
	summarizeScenarioScope,
	type ActiveOffer,
	type OfferAction,
	type OfferCondition,
	type OfferSchedule,
} from "@store/shared";

import type { StatusTone } from "@/components/shared/StatusPill";
import type { AdminOffer } from "@/types/models";

/** Matches `--color-accent-500` — persisted on offer documents as hex. */
export const DEFAULT_OFFER_COLOR = "#e1ff51";

export const ACCENT_OPTIONS = [
	{ label: "Lime", value: "#e1ff51" },
	{ label: "Cyan", value: "#06b6d4" },
	{ label: "Purple", value: "#a855f7" },
	{ label: "Rose", value: "#f43f5e" },
	{ label: "Orange", value: "#f97316" },
	{ label: "Amber", value: "#f59e0b" },
	{ label: "Emerald", value: "#10b981" },
	{ label: "Teal", value: "#14b8a6" },
	{ label: "Blue", value: "#3b82f6" },
	{ label: "Indigo", value: "#6366f1" },
	{ label: "Pink", value: "#ec4899" },
	{ label: "Slate", value: "#64748b" },
	{ label: "Red", value: "#ef4444" },
	{ label: "Yellow", value: "#eab308" },
	{ label: "Green", value: "#22c55e" },
	{ label: "Fuchsia", value: "#d946ef" },
];

export type DrawerState = { mode: "new" } | { mode: "edit"; offer: AdminOffer; step?: number } | null;

export type OfferStatus = "live" | "scheduled" | "expired" | "hidden";
export type OfferStatusFilter = OfferStatus | "all";

export const STATUS_FILTERS: { id: OfferStatusFilter; label: string }[] = [
	{ id: "all", label: "All" },
	{ id: "live", label: "Live" },
	{ id: "scheduled", label: "Scheduled" },
	{ id: "expired", label: "Expired" },
	{ id: "hidden", label: "Hidden" },
];

export const STATUS_META: Record<OfferStatus, { label: string; tone: StatusTone }> = {
	live: { label: "Live", tone: "success" },
	scheduled: { label: "Scheduled", tone: "info" },
	expired: { label: "Expired", tone: "danger" },
	hidden: { label: "Hidden", tone: "neutral" },
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getOfferStatus(offer: AdminOffer, now: number): OfferStatus {
	if (!offer.isActive) {
		return "hidden";
	}
	const start = offer.schedule?.startDate ? new Date(offer.schedule.startDate).getTime() : null;
	const end = offer.schedule?.endDate ? new Date(offer.schedule.endDate).getTime() : null;
	if (end !== null && now > end) {
		return "expired";
	}
	if (start !== null && now < start) {
		return "scheduled";
	}
	return "live";
}

export function summarizeAction(action: OfferAction): string {
	const target = action?.target === "cart_total" ? "cart total" : "matched items";
	if (action?.type === "free_shipping") {
		return "Free shipping";
	}
	if (action?.type === "percentage_discount") {
		return `${action.value}% off ${target}`;
	}
	if (action?.type === "fixed_amount_discount") {
		return `${formatPrice(action.value)} off ${target}`;
	}
	return "Discount";
}

export function defaultCatalogConditions(): OfferCondition[] {
	return [
		{
			type: "group",
			operator: "or",
			value: [{ type: "group", operator: "and", value: [] }],
		},
	];
}

export function summarizeOfferScope(conditions: OfferCondition[]): string {
	if (isCheckoutOnlyOffer({ conditions } as ActiveOffer)) {
		const cartTotal = conditions.find((condition) => condition.type === "cart_total");
		const paymentMethod = conditions.find((condition) => condition.type === "payment_method");
		if (paymentMethod && typeof paymentMethod.value === "string") {
			return `Checkout · ${getPaymentMethodLabel(paymentMethod.value)}`;
		}
		if (cartTotal && typeof cartTotal.value === "number") {
			return `Checkout · ${formatPrice(cartTotal.value)}+`;
		}
		return "Checkout";
	}

	const scenarios = extractOfferScenarios(conditions);
	if (scenarios.length === 0) {
		return "Catalog · incomplete";
	}

	const parts = scenarios.map((scenario) => {
		const scope = summarizeScenarioScope(scenario);
		if (scope.productIds.length > 0) {
			return scope.productIds.length === 1 ? "1 product" : `${scope.productIds.length} products`;
		}
		if (scope.categorySlugs.length > 0) {
			return scope.categorySlugs.join(", ");
		}
		return "incomplete";
	});

	return `Catalog · ${parts.join(" or ")}`;
}

export function summarizeSchedule(schedule: OfferSchedule): string | null {
	const parts: string[] = [];
	const days = schedule?.daysOfWeek;
	if (days?.length) {
		parts.push(
			[...days]
				.sort((first, second) => first - second)
				.map((day) => WEEKDAY_LABELS[day])
				.filter(Boolean)
				.join(", "),
		);
	}
	if (schedule?.startTime || schedule?.endTime) {
		parts.push(`${schedule.startTime ?? "00:00"}–${schedule.endTime ?? "23:59"}`);
	}
	return parts.length ? parts.join(" · ") : null;
}

export function summarizeWindow(offer: AdminOffer, status: OfferStatus): string {
	const start = offer.schedule?.startDate;
	const end = offer.schedule?.endDate;
	if (status === "scheduled" && start) {
		return `Starts ${formatRelativeDate(new Date(start).toISOString())}`;
	}
	if (status === "expired" && end) {
		return `Ended ${formatRelativeDate(new Date(end).toISOString())}`;
	}
	if (end) {
		return `Ends ${formatRelativeDate(new Date(end).toISOString())}`;
	}
	return "Open-ended";
}
