/**
 * Return / warranty claim side effects shared by the storefront (create) and
 * admin (status changes): restocking received items and notifications.
 *
 *   - Restock is idempotent per claim line: the line's `restocked` flag is
 *     claimed atomically before the variant quantity `$inc`, so a retried or
 *     concurrent "received" can never add the same unit twice.
 *   - Staff get an email for every new claim; customers get a WhatsApp on
 *     each status change (via `sendCustomerWhatsApp` in `@store/shared/server`
 *     when that transport is available — resolved at runtime so this module
 *     never hard-depends on it).
 */

import * as sharedServer from "@store/shared/server";
import {
	formatReturnRequestReference,
	logger,
	resolvePublicSiteUrl,
	RETURN_REQUEST_REASON_LABELS,
	RETURN_REQUEST_STATUS_DESCRIPTIONS,
	RETURN_REQUEST_STATUS_LABELS,
	RETURN_REQUEST_TYPE_LABELS,
	type ReturnRequestStatus,
} from "@store/shared";

import { releaseStock, type StockLine } from "./inventory";
import { getIntegrationSettings } from "./integrationSettings";
import { ReturnRequest, type ReturnRequestAttributes } from "./models";
import { collectStaffEmailRecipients } from "./staffNotifyContacts";
import { getStoreSettings } from "./storeSettings";

type ReturnRequestLike = Pick<ReturnRequestAttributes, "orderNumber" | "customerSnapshot" | "type" | "reason" | "details" | "items" | "status"> & {
	_id: { toString(): string };
};

/**
 * Apply per-line restock decisions for a received claim. Lines marked `true`
 * are returned to stock exactly once; `false` is recorded as "not restocked".
 * Returns how many units went back on the shelf and the restocked lines
 * (for `dispatchStockAlertsForReleasedStock` from `after()`).
 */
export async function applyReturnRestockDecisions(requestId: string, decisions: ReadonlyMap<string, boolean>): Promise<{ restockedUnits: number; restockedLines: StockLine[] }> {
	const request = await ReturnRequest.findById(requestId).select("items").lean();
	if (!request) {
		return { restockedUnits: 0, restockedLines: [] };
	}
	let restockedUnits = 0;
	const restockedLines: StockLine[] = [];
	for (const item of request.items ?? []) {
		const itemId = String(item._id);
		const decision = decisions.get(itemId);
		if (decision === undefined) {
			continue;
		}
		if (!decision) {
			await ReturnRequest.updateOne({ _id: requestId, "items._id": item._id, "items.restocked": { $ne: true } }, { $set: { "items.$.restock": false } });
			continue;
		}
		const claimed = await ReturnRequest.updateOne(
			{ _id: requestId, items: { $elemMatch: { _id: item._id, restocked: { $ne: true } } } },
			{ $set: { "items.$.restock": true, "items.$.restocked": true } },
		);
		if (claimed.modifiedCount !== 1) {
			continue;
		}
		const line: StockLine = { productId: String(item.productId), variantId: String(item.variantId), quantity: item.quantity };
		await releaseStock([line]);
		restockedLines.push(line);
		restockedUnits += item.quantity;
	}
	return { restockedUnits, restockedLines };
}

/** Email every staff inbox about a new claim. Best-effort, never throws. */
export async function notifyStaffOfReturnRequest(request: ReturnRequestLike): Promise<void> {
	try {
		const [integration, settings] = await Promise.all([getIntegrationSettings(), getStoreSettings()]);
		const recipients = await collectStaffEmailRecipients(integration, settings);
		if (recipients.length === 0) {
			return;
		}
		const reference = formatReturnRequestReference(request._id.toString());
		const adminBase = integration.adminSiteUrl?.trim() || process.env.ADMIN_SITE_URL?.trim() || "";
		const link = adminBase ? `${adminBase.replace(/\/$/, "")}/returns?request=${encodeURIComponent(request._id.toString())}` : "/returns";
		const typeLabel = RETURN_REQUEST_TYPE_LABELS[request.type] ?? request.type;
		const body = [
			`New ${typeLabel.toLowerCase()} ${reference} on ${settings.siteName}`,
			"",
			`Order: ${request.orderNumber}`,
			`Customer: ${request.customerSnapshot?.name ?? "Customer"}${request.customerSnapshot?.phoneNumber ? ` · ${request.customerSnapshot.phoneNumber}` : ""}`,
			`Reason: ${RETURN_REQUEST_REASON_LABELS[request.reason] ?? request.reason}`,
			request.details ? `Details: ${request.details}` : "",
			"",
			"Items:",
			...(request.items ?? []).map((item) => `- ${item.productName}${item.variantSummary ? ` (${item.variantSummary})` : ""} × ${item.quantity}`),
			"",
			`Open in admin: ${link}`,
		]
			.filter((line) => line !== "")
			.join("\n");
		await sharedServer.dispatchStaffEmailAlerts({
			recipients,
			subject: `${typeLabel} ${reference} · ${request.orderNumber} · ${settings.siteName}`,
			body,
			context: { returnRequestId: request._id.toString() },
		});
	} catch (error) {
		logger.warn({ error, orderNumber: request.orderNumber }, "Return request staff email failed");
	}
}

type CustomerWhatsAppSender = (input: { phone: string; text: string; kind: string }) => Promise<unknown>;

/** Resolve the customer WhatsApp transport if the shared server package provides it. */
function resolveCustomerWhatsAppSender(): CustomerWhatsAppSender | null {
	const candidate = (sharedServer as unknown as Record<string, unknown>).sendCustomerWhatsApp;
	return typeof candidate === "function" ? (candidate as CustomerWhatsAppSender) : null;
}

/** WhatsApp the customer about a claim's new status. Best-effort, never throws. */
export async function notifyCustomerOfReturnStatus(request: ReturnRequestLike, status: ReturnRequestStatus): Promise<void> {
	const send = resolveCustomerWhatsAppSender();
	const phone = request.customerSnapshot?.phoneNumber?.trim();
	if (!send || !phone) {
		return;
	}
	try {
		const settings = await getStoreSettings();
		const reference = formatReturnRequestReference(request._id.toString());
		const siteUrl = resolvePublicSiteUrl(settings.publicSiteUrl).replace(/\/$/, "");
		const orderLink = `${siteUrl}/account/orders/${encodeURIComponent(request.orderNumber)}`;
		const firstName = (request.customerSnapshot?.name ?? "").trim().split(/\s+/)[0] ?? "";
		const text = [
			`${firstName ? `${firstName}, your` : "Your"} ${settings.siteName} ${(RETURN_REQUEST_TYPE_LABELS[request.type] ?? "claim").toLowerCase()} ${reference} for order ${request.orderNumber} is now: ${RETURN_REQUEST_STATUS_LABELS[status]}.`,
			RETURN_REQUEST_STATUS_DESCRIPTIONS[status],
			orderLink,
		].join("\n");
		await send({ phone, text, kind: `return-${status}` });
	} catch (error) {
		logger.warn({ error, orderNumber: request.orderNumber, status }, "Return request customer WhatsApp failed");
	}
}
