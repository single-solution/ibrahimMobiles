import mongoose, { Schema, type Model } from "mongoose";

export const ANALYTICS_EVENT_TYPES = ["page_view", "web_vital", "custom", "search", "error_404"] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number];

export const WEB_VITAL_METRICS = ["LCP", "CLS", "INP", "FID", "TTFB"] as const;
export type WebVitalMetric = (typeof WEB_VITAL_METRICS)[number];

export const VITAL_RATINGS = ["good", "needs-improvement", "poor"] as const;
export type VitalRating = (typeof VITAL_RATINGS)[number];

export const DEVICE_TYPES = ["mobile", "desktop", "tablet"] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

export interface AnalyticsEventAttributes {
	eventType: AnalyticsEventType;
	path: string;
	title?: string;
	referrer?: string;
	sessionId: string;
	visitorId?: string;
	device: DeviceType;
	browser?: string;
	os?: string;
	country?: string;
	city?: string;
	region?: string;
	vitalMetric?: WebVitalMetric;
	vitalValue?: number;
	vitalRating?: VitalRating;
	durationMs?: number;
	eventName?: string;
	eventData?: Record<string, unknown>;
}

const analyticsEventSchema = new Schema<AnalyticsEventAttributes>(
	{
		eventType: { type: String, enum: ANALYTICS_EVENT_TYPES, required: true },
		path: { type: String, required: true, trim: true },
		title: { type: String, trim: true },
		referrer: { type: String, trim: true },
		sessionId: { type: String, required: true, trim: true },
		visitorId: { type: String, trim: true },
		device: { type: String, enum: DEVICE_TYPES, default: "desktop" },
		browser: { type: String, trim: true },
		os: { type: String, trim: true },
		country: { type: String, trim: true },
		city: { type: String, trim: true },
		region: { type: String, trim: true },
		vitalMetric: { type: String, enum: WEB_VITAL_METRICS },
		vitalValue: { type: Number },
		vitalRating: { type: String, enum: VITAL_RATINGS },
		durationMs: { type: Number, default: 0 },
		eventName: { type: String, trim: true },
		eventData: { type: Schema.Types.Mixed },
	},
	{ timestamps: true },
);

/** Raw analytics rows are kept 90 days — keeps the collection bounded on
 *  the free Atlas tier. Ascending TTL index also serves `createdAt` sorts in
 *  either direction (replaces the old `createdAt_-1` index, which can be
 *  dropped manually once this one has built). */
const ANALYTICS_RETENTION_SECONDS = 90 * 24 * 60 * 60;

analyticsEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: ANALYTICS_RETENTION_SECONDS });
// Write-heavy collection: keep the index set to what the admin analytics
// queries (apps/admin/src/lib/server/analytics/**) actually use.
//   • TTL `createdAt` — live visitors (`createdAt` window), city breakdown,
//     recent-events feed (`sort createdAt -1`).
//   • `{ eventType, createdAt }` — every overview / funnel aggregate
//     (`eventType: "page_view" | "search" | "error_404"` + period).
//   • `{ eventType, vitalMetric, createdAt }` — Speed Insights per-metric
//     aggregates on sampled `web_vital` rows.
// Older single-field / per-dimension indexes are dropped by
// `npm run db:indexes -- --drop-extra`.
analyticsEventSchema.index({ eventType: 1, createdAt: -1 });
analyticsEventSchema.index({ eventType: 1, vitalMetric: 1, createdAt: -1 });

export const AnalyticsEvent: Model<AnalyticsEventAttributes> =
	(mongoose.models.AnalyticsEvent as Model<AnalyticsEventAttributes>) ?? mongoose.model<AnalyticsEventAttributes>("AnalyticsEvent", analyticsEventSchema);
