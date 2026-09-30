import mongoose, { Schema, type Model } from "mongoose";

/**
 * Retry queue for outbound notifications (email / WhatsApp) whose first
 * send failed. Written by `enqueueOutboxNotification`, drained by
 * `processNotificationOutbox` from `/api/cron/notifications`.
 *
 * Rows hold a phone / email and the message text, so they are short-lived:
 * `expiresAt` is set once a row is sent (7 days) or given up on (30 days)
 * and a TTL index purges it. Pending rows never expire.
 */

export const OUTBOX_CHANNELS = ["email", "whatsapp"] as const;
export type OutboxChannel = (typeof OUTBOX_CHANNELS)[number];

export const OUTBOX_STATUSES = ["pending", "sent", "failed"] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export interface OutboxEmailPayload {
	to: string;
	subject: string;
	text: string;
	html?: string;
	replyTo?: string;
}

export interface OutboxWhatsAppPayload {
	phone: string;
	text: string;
}

export interface NotificationOutboxAttributes {
	channel: OutboxChannel;
	/** Log label, e.g. `order-dispatched`, `staff-alert`. */
	kind: string;
	payload: OutboxEmailPayload | OutboxWhatsAppPayload;
	status: OutboxStatus;
	attempts: number;
	nextAttemptAt: Date;
	/** Claim lease so overlapping cron runs never send the same row twice. */
	lockedUntil?: Date;
	lastError?: string;
	sentAt?: Date;
	expiresAt?: Date;
}

const KIND_MAX_LENGTH = 60;
const LAST_ERROR_MAX_LENGTH = 300;

const notificationOutboxSchema = new Schema<NotificationOutboxAttributes>(
	{
		channel: { type: String, enum: OUTBOX_CHANNELS, required: true },
		kind: { type: String, required: true, trim: true, maxlength: KIND_MAX_LENGTH },
		payload: { type: Schema.Types.Mixed, required: true },
		status: { type: String, enum: OUTBOX_STATUSES, required: true, default: "pending" },
		attempts: { type: Number, required: true, min: 0, default: 0 },
		nextAttemptAt: { type: Date, required: true },
		lockedUntil: { type: Date },
		lastError: { type: String, trim: true, maxlength: LAST_ERROR_MAX_LENGTH },
		sentAt: { type: Date },
		expiresAt: { type: Date },
	},
	{ timestamps: true },
);

// Worker scan: due pending rows, oldest first.
notificationOutboxSchema.index({ status: 1, nextAttemptAt: 1 }, { name: "status_1_nextAttemptAt_1" });
// Purge sent / given-up rows (pending rows have no expiresAt and are kept).
notificationOutboxSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "expiresAt_ttl" });

export const NotificationOutbox: Model<NotificationOutboxAttributes> =
	(mongoose.models.NotificationOutbox as Model<NotificationOutboxAttributes>) ?? mongoose.model<NotificationOutboxAttributes>("NotificationOutbox", notificationOutboxSchema);
