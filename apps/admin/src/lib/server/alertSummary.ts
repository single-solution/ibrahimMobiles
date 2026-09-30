import { connectDB, Inquiry, Order, SIGNED_IN_INQUIRY_FILTER } from "@store/db";

import { loadVariantStockSummary, resolveLowStockThreshold } from "@/lib/server/inventoryStats";

export interface AlertSummary {
	unreadInquiries: number;
	pendingPayments: number;
	lowStockVariants: number;
	openInquiries: number;
}

export async function loadAlertSummary(): Promise<AlertSummary> {
	await connectDB();
	const lowStockThreshold = await resolveLowStockThreshold();

	const [unreadInquiries, pendingPayments, stock, openInquiries] = await Promise.all([
		Inquiry.countDocuments({
			...SIGNED_IN_INQUIRY_FILTER,
			unreadByTeam: { $gt: 0 },
		}),
		Order.countDocuments({ status: "pending-payment" }),
		loadVariantStockSummary(lowStockThreshold),
		Inquiry.countDocuments({
			...SIGNED_IN_INQUIRY_FILTER,
			status: { $in: ["open", "awaiting-customer"] },
		}),
	]);

	return {
		unreadInquiries,
		pendingPayments,
		lowStockVariants: stock.lowStockVariants,
		openInquiries,
	};
}
