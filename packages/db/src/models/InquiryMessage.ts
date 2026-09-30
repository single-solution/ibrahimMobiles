import mongoose, { Schema, type Model } from "mongoose";

import { inquiryMessageSchema, type InquiryMessageAttributes } from "./Inquiry";

/**
 * One chat message in an `Inquiry` thread, stored as its own document so a
 * long-running conversation can never approach MongoDB's 16 MB document limit
 * and polls read only the messages they need (indexed `since` / `before`
 * queries instead of loading the whole thread).
 *
 * The shape is the embedded `Inquiry.messages` subdocument schema, cloned —
 * author, authorName, authorUserId, body, attachments (image / file
 * discriminator), createdAt, readByCustomerAt — plus `inquiryId`. Migrated
 * messages keep their original subdocument `_id`, so ids held by clients
 * (pagination cursors, read receipts) stay stable.
 *
 * Read / write through `packages/db/src/inquiryMessages.ts`, which also falls
 * back to the legacy embedded array for threads not migrated yet.
 */
export interface InquiryMessageDocAttributes extends InquiryMessageAttributes {
	inquiryId: mongoose.Types.ObjectId;
}

const inquiryMessageDocSchema = inquiryMessageSchema.clone() as unknown as Schema<InquiryMessageDocAttributes>;
inquiryMessageDocSchema.add({
	inquiryId: { type: Schema.Types.ObjectId, ref: "Inquiry", required: true },
});
inquiryMessageDocSchema.set("collection", "inquirymessages");

// Thread timeline: latest page (sort desc + limit), `before` cursor pages and
// `since` polls all walk this index within one thread. `_id` breaks ties for
// messages sharing a millisecond. Also serves the per-thread read-receipt
// `updateMany` (author / readByCustomerAt filtered within the thread's range),
// so no separate unread index is needed.
inquiryMessageDocSchema.index({ inquiryId: 1, createdAt: 1, _id: 1 });

export const InquiryMessage: Model<InquiryMessageDocAttributes> =
	(mongoose.models.InquiryMessage as Model<InquiryMessageDocAttributes>) ?? mongoose.model<InquiryMessageDocAttributes>("InquiryMessage", inquiryMessageDocSchema);
