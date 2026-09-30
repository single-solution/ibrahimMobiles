import type { Types } from "mongoose";

import type { ReturnRequestAttributes, WithTimestamps } from "@store/db";
import {
	asArray,
	asNumber,
	asString,
	formatReturnRequestReference,
	objectIdString,
	toIsoDate,
	type OrderMoneySummary,
	type ReturnRequestReason,
	type ReturnRequestStatus,
	type ReturnRequestType,
} from "@store/shared";

export type ReturnRequestLean = WithTimestamps<ReturnRequestAttributes> & { _id: Types.ObjectId };

export interface AdminReturnRequestSummary {
	id: string;
	reference: string;
	orderId: string;
	orderNumber: string;
	customer: { id: string; name: string; phoneNumber: string };
	type: ReturnRequestType;
	reason: ReturnRequestReason;
	status: ReturnRequestStatus;
	itemCount: number;
	itemsLabel: string;
	createdAt: string;
	updatedAt: string;
}

export interface AdminReturnRequestItem {
	id: string;
	orderItemId: string;
	productId: string;
	variantId: string;
	productName: string;
	variantSummary: string;
	quantity: number;
	serial?: string;
	restock?: boolean;
	restocked: boolean;
}

export interface AdminReturnRequest extends AdminReturnRequestSummary {
	details?: string;
	photos: string[];
	items: AdminReturnRequestItem[];
	staffNotes: Array<{ id: string; note: string; authorName: string; createdAt: string }>;
	history: Array<{ id: string; from?: ReturnRequestStatus; to: ReturnRequestStatus; actorKind: string; actorName?: string; note?: string; occurredAt: string }>;
	refundedRupees: number;
	resolvedAt?: string;
	closedAt?: string;
	/** Money held on the linked order — bounds the refund that can be recorded. */
	orderMoney?: OrderMoneySummary;
	orderPayment?: string;
}

export function summariseReturnRequest(doc: ReturnRequestLean): AdminReturnRequestSummary {
	const id = objectIdString(doc._id);
	const items = asArray<ReturnRequestLean["items"][number]>(doc.items);
	return {
		id,
		reference: formatReturnRequestReference(id),
		orderId: objectIdString(doc.orderId),
		orderNumber: asString(doc.orderNumber),
		customer: {
			id: objectIdString(doc.customerId),
			name: asString(doc.customerSnapshot?.name, "Customer"),
			phoneNumber: asString(doc.customerSnapshot?.phoneNumber),
		},
		type: doc.type,
		reason: doc.reason,
		status: doc.status,
		itemCount: items.reduce((sum, item) => sum + asNumber(item.quantity), 0),
		itemsLabel: items.map((item) => `${item.productName}${item.quantity > 1 ? ` × ${item.quantity}` : ""}`).join(", "),
		createdAt: toIsoDate(doc.createdAt),
		updatedAt: toIsoDate(doc.updatedAt),
	};
}

export function toReturnRequestResponse(doc: ReturnRequestLean, extras: { orderMoney?: OrderMoneySummary; orderPayment?: string } = {}): AdminReturnRequest {
	return {
		...summariseReturnRequest(doc),
		details: doc.details,
		photos: asArray<string>(doc.photos),
		items: asArray<ReturnRequestLean["items"][number]>(doc.items).map((item) => ({
			id: objectIdString(item._id),
			orderItemId: objectIdString(item.orderItemId),
			productId: objectIdString(item.productId),
			variantId: objectIdString(item.variantId),
			productName: asString(item.productName),
			variantSummary: asString(item.variantSummary),
			quantity: asNumber(item.quantity),
			serial: item.serial,
			restock: item.restock,
			restocked: item.restocked === true,
		})),
		staffNotes: asArray<ReturnRequestLean["staffNotes"][number]>(doc.staffNotes).map((note) => ({
			id: objectIdString(note._id),
			note: asString(note.note),
			authorName: asString(note.authorName),
			createdAt: toIsoDate(note.createdAt),
		})),
		history: asArray<ReturnRequestLean["history"][number]>(doc.history).map((entry) => ({
			id: objectIdString(entry._id),
			from: entry.from,
			to: entry.to,
			actorKind: entry.actorKind,
			actorName: entry.actorName,
			note: entry.note,
			occurredAt: toIsoDate(entry.occurredAt),
		})),
		refundedRupees: asNumber(doc.refundedRupees),
		resolvedAt: doc.resolvedAt ? toIsoDate(doc.resolvedAt) : undefined,
		closedAt: doc.closedAt ? toIsoDate(doc.closedAt) : undefined,
		...extras,
	};
}
