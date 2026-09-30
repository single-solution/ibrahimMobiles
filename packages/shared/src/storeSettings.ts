/**
 * Runtime store settings — the values an admin can change without a deploy.
 *
 * Two layers cooperate:
 *   1. `STORE_SETTING_DEFAULTS` here — the factory defaults baked into the
 *      bundle. They guarantee the storefront always has a sane value, even
 *      before the admin has saved anything or if Mongo is unreachable.
 *   2. The `Setting` collection in MongoDB — the admin's overrides. Every
 *      key managed here is stored with the `store.` prefix so it can't
 *      collide with future ad-hoc settings (e.g. `feature.<name>`).
 *
 * Consumers MUST go through `getStoreSettings()` (in `@store/db`) on the
 * server, or receive the values as props from a server component. Never
 * import `STORE_SETTING_DEFAULTS` directly from a UI component — that
 * defeats the whole point of admin manageability.
 */

import { DEFAULT_COURIERS_JSON } from "./couriers";
import { DEFAULT_CUSTOMER_ORDER_MESSAGES } from "./customerMessages";
import { DEFAULT_PRIVACY_POLICY_HTML, DEFAULT_RETURN_POLICY_HTML, DEFAULT_SHIPPING_POLICY_HTML, DEFAULT_TERMS_POLICY_HTML, DEFAULT_WARRANTY_POLICY_HTML } from "./policies";

export interface StoreSettings {
	/** Storefront brand name shown in the header, footer, page titles, and AI assistant greeting. */
	siteName: string;
	/** One-line storefront tagline used in the homepage hero / OG metadata. */
	siteTagline: string;
	/**
	 * Public storefront origin (e.g. `https://www.yourstore.com`). Used by the
	 * admin's "View storefront" links and as the canonical base for SEO tags.
	 * Empty string falls back to the `*_SITE_URL` / `STOREFRONT_BASE_URL` env
	 * vars so existing deploys keep working without an admin save.
	 */
	publicSiteUrl: string;

	/**
	 * Brand mark URLs used by the storefront chrome. Each pair has a light
	 * variant (sits on light surfaces — top header, login screen) and a
	 * dark variant (sits on the dark footer, dark system favicons).
	 *
	 * Empty string = no upload → the chrome falls back to the wordmark
	 * (`siteName`) only, no badge/icon. Browsers fall back to whichever
	 * favicon variant is present, or to `/favicon.ico` when both are empty.
	 */
	brandLogoLight: string;
	brandLogoDark: string;
	brandFaviconLight: string;
	brandFaviconDark: string;

	/** Mobile/cell number callers reach for sales + support (phone calls only — not WhatsApp chat links). */
	supportPhone: string;
	/** Landline number printed in the footer. */
	supportLandline: string;
	/** Public support email shown on the storefront and used in transactional copy. */
	supportEmail: string;
	/** Customer-facing WhatsApp for storefront chat links (footer, PDP, orders). Not support phone or staff alert numbers. */
	whatsappNumber: string;

	/** First line of the physical store address (street/area). */
	storeAddressLine1: string;
	/** Second line of the physical store address (city/country). */
	storeAddressLine2: string;
	/** Human-readable opening hours, e.g. `Mon–Sat · 11 AM – 9 PM`. */
	storeHours: string;
	/** Registered / legal business name printed in the footer and policies (empty = store name only). */
	legalBusinessName: string;
	/** Tax registration number (e.g. NTN) printed in the footer when set. */
	businessTaxId: string;

	socialFacebook: string;
	socialInstagram: string;
	socialTiktok: string;
	socialYoutube: string;
	socialGoogleMaps: string;
	/**
	 * Public Google Business Profile link (the "Share" URL of the profile,
	 * e.g. `https://g.page/r/…` or a `maps.app.goo.gl` link). Added to
	 * Organization `sameAs` and surfaced in the admin SEO health checklist.
	 */
	googleBusinessProfileUrl: string;

	/** Order subtotal in rupees above which delivery is free. */
	freeDeliveryThresholdRupees: number;
	/** Flat courier fee when delivery is not free. */
	courierFlatFeeRupees: number;
	/** Default warranty period (in months) shown on product pages. */
	defaultWarrantyMonths: number;
	/** Number of days the moneyback window stays open. */
	moneybackDays: number;
	/** Return & refund policy shown in checkout and policy modals (sanitized HTML). */
	returnPolicyHtml: string;
	/** Privacy policy shown in checkout and policy modals (sanitized HTML). */
	privacyPolicyHtml: string;
	/** Terms & conditions page `/policies/terms` (sanitized HTML, `{{token}}` templates allowed). */
	termsPolicyHtml: string;
	/** Warranty policy page `/policies/warranty` (sanitized HTML). */
	warrantyPolicyHtml: string;
	/** Shipping & delivery page `/policies/shipping` (sanitized HTML). */
	shippingPolicyHtml: string;
	/** % of order total returned as loyalty points (e.g. 1 → 1% back). */
	loyaltyEarnPercent: number;
	/**
	 * Months after which earned points expire (oldest first). `0` = points
	 * never expire. Applied by the `/api/cron/loyalty-expiry` job.
	 */
	loyaltyPointsExpiryMonths: number;

	// ── Payment method availability ─────────────────────────────────────────
	/** Show bank transfer at checkout (lowest cost — manual confirmation). */
	paymentBankTransferEnabled: boolean;
	/** Show cash on delivery at checkout. */
	paymentCodEnabled: boolean;
	/** Extra % added to subtotal when the customer picks cash on delivery. */
	codSurchargePercent: number;

	// ── COD safety (see `codSafety.ts`) ─────────────────────────────────────
	/** Orders above this total can't use cash on delivery (0 = no cap). */
	codMaxOrderRupees: number;
	/** Flat advance every COD order pays by bank transfer before dispatch (0 = none). Wins over the percent. */
	codAdvanceRupees: number;
	/** Advance as % of the COD order total (0 = none). Ignored when a flat advance is set. */
	codAdvancePercent: number;
	/** Hours a COD order waits for staff confirmation before it auto-cancels (0 = never). */
	codConfirmationHours: number;
	/** Customers with at least this many return-to-origin orders get a warning flag (0 = off). */
	rtoWarningThreshold: number;
	/** Flagged customers must pay the COD advance (or bank transfer when no advance is set). */
	rtoRequireAdvance: boolean;

	// ── Bank transfer details (shown at checkout + order pages) ─────────────
	bankName: string;
	bankAccountTitle: string;
	bankAccountNumber: string;
	bankIban: string;

	// ── Checkout copy ───────────────────────────────────────────────────────
	/** Short note under the bank transfer chip. */
	paymentBankTransferNote: string;
	/** Short note under the cash on delivery chip. */
	paymentCodNote: string;

	// ── Global Notices & Media ────────────────────────────────────────────────────────
	/** Global delivery note shown on PDPs and checkout (e.g., "3 to 5 working days"). */
	globalDeliveryNote: string;
	/** Text for the global store notice banner. */
	storeNoticeText: string;
	/** Whether the global store notice banner is enabled. */
	storeNoticeEnabled: boolean;
	/** Main headline line 1 text (e.g. "Inspected"). */
	heroHeadlineLine1: string;
	/** Whether main headline line 1 is hidden. */
	heroHeadlineLine1Hidden: boolean;
	/** Main headline line 2 text (e.g. "Trusted"). */
	heroHeadlineLine2: string;
	/** Whether main headline line 2 is hidden. */
	heroHeadlineLine2Hidden: boolean;
	/** Whether floating animating product names are enabled in the hero banner. */
	heroFloatingProductsEnabled: boolean;
	/** Badge / scroll cue text at bottom of hero (e.g. "We Are Different"). */
	heroBadgeText: string;
	/** Whether the bottom scroll cue / badge is hidden. */
	heroBadgeHidden: boolean;
	/** Video URL for "Who We Are & What We Do" hero modal. */
	heroVideoWhoWeAreUrl: string;
	/** Whether the "Who We Are & What We Do" preview button is hidden. */
	heroVideoWhoWeAreHidden: boolean;
	/** Video URL for "How We Get & Deliver" hero modal. */
	heroVideoHowWeDeliverUrl: string;
	/** Whether the "How We Get & Deliver" preview button is hidden. */
	heroVideoHowWeDeliverHidden: boolean;
	/** Whether the hero action video preview buttons are hidden. */
	heroVideoButtonsHidden: boolean;
	/** Ambient background video URL played behind the storefront hero banner. */
	heroBackgroundVideoUrl: string;
	/** Opacity (0 to 100%) of the ambient background video. */
	heroBackgroundVideoOpacity: number;

	// ── Inventory ───────────────────────────────────────────────────────────
	/**
	 * Low-stock alert threshold — variant stock counts at or below this trigger
	 * the dashboard low-stock KPI and the bell-menu "low stock" alert. Stored
	 * as a number rather than a constant so a busy weekend can ratchet it up.
	 */
	lowStockThreshold: number;

	// ── Marketing pixels (empty = disabled) ─────────────────────────────────
	/** Meta (Facebook) Pixel ID — bare numeric ID, e.g. `123456789012345`. */
	metaPixelId: string;
	/** GA4 measurement ID, e.g. `G-XXXXXXXXXX`. */
	googleAnalyticsId: string;
	/** Google Tag Manager container ID, e.g. `GTM-XXXXXXX`. */
	googleTagManagerId: string;
	/**
	 * "GA4 is managed inside GTM": when on and a GTM container is set, the
	 * storefront does not load gtag.js for `googleAnalyticsId` nor send
	 * direct gtag events — conversions only go to the GTM `dataLayer`, so a
	 * GA4 tag configured in the container doesn't count everything twice.
	 */
	ga4ViaGtm: boolean;
	/** TikTok Pixel ID, e.g. `CXXXXXXXXXXXXXXXXX`. */
	tiktokPixelId: string;
	/**
	 * Show the cookie-consent banner. It only appears when at least one
	 * marketing / analytics tag above is configured. When off, those tags run
	 * for everyone as if consent were granted.
	 */
	consentBannerEnabled: boolean;

	// ── Customer order notifications (WhatsApp via Connectivity.pk) ─────────
	/** Send order-status WhatsApp messages to customers (only takes effect when Connectivity.pk is configured). */
	customerWhatsAppNotificationsEnabled: boolean;
	/** Also message the customer when the order is packed (off by default — dispatched follows soon after). */
	customerMsgPackedEnabled: boolean;
	/** Message templates (`{{placeholders}}`, see `CUSTOMER_MESSAGE_PLACEHOLDERS`). Blank = factory default. */
	customerMsgPlaced: string;
	customerMsgConfirmed: string;
	customerMsgPacked: string;
	customerMsgDispatched: string;
	customerMsgDelivered: string;
	customerMsgCancelled: string;
	customerMsgRefunded: string;

	// ── Fulfilment ──────────────────────────────────────────────────────────
	/** JSON list of couriers `{ name, slug, trackingUrlTemplate }` — parse with `parseCourierList`. */
	couriersJson: string;
	/** Success-page promise for the first step, e.g. `Within 2 hours`. */
	orderPrepSlaText: string;
	/** Success-page courier delivery window, e.g. `2–4 working days`. */
	courierDeliverySlaText: string;
	/** Success-page pickup readiness, e.g. `Same day`. */
	pickupReadySlaText: string;
}

export function hasBankTransferDetailsConfigured(settings: Pick<StoreSettings, "bankAccountNumber" | "bankIban">): boolean {
	return Boolean(settings.bankAccountNumber.trim() || settings.bankIban.trim());
}

export const STORE_SETTING_DEFAULTS: StoreSettings = {
	siteName: "Ibrahim Mobile Store",
	siteTagline: "",
	publicSiteUrl: "",

	brandLogoLight: "",
	brandLogoDark: "",
	brandFaviconLight: "",
	brandFaviconDark: "",

	supportPhone: "",
	supportLandline: "",
	supportEmail: "",
	whatsappNumber: "",

	storeAddressLine1: "",
	storeAddressLine2: "",
	storeHours: "",
	legalBusinessName: "",
	businessTaxId: "",

	socialFacebook: "",
	socialInstagram: "",
	socialTiktok: "",
	socialYoutube: "",
	socialGoogleMaps: "",
	googleBusinessProfileUrl: "",

	freeDeliveryThresholdRupees: 50_000,
	courierFlatFeeRupees: 1_500,
	defaultWarrantyMonths: 6,
	moneybackDays: 15,
	returnPolicyHtml: DEFAULT_RETURN_POLICY_HTML,
	privacyPolicyHtml: DEFAULT_PRIVACY_POLICY_HTML,
	termsPolicyHtml: DEFAULT_TERMS_POLICY_HTML,
	warrantyPolicyHtml: DEFAULT_WARRANTY_POLICY_HTML,
	shippingPolicyHtml: DEFAULT_SHIPPING_POLICY_HTML,
	loyaltyEarnPercent: 1,
	loyaltyPointsExpiryMonths: 0,

	paymentBankTransferEnabled: true,
	paymentCodEnabled: true,
	codSurchargePercent: 0,

	codMaxOrderRupees: 0,
	codAdvanceRupees: 0,
	codAdvancePercent: 0,
	codConfirmationHours: 24,
	rtoWarningThreshold: 2,
	rtoRequireAdvance: false,

	bankName: "",
	bankAccountTitle: "",
	bankAccountNumber: "",
	bankIban: "",

	paymentBankTransferNote: "",
	paymentCodNote: "",

	globalDeliveryNote: "3 to 5 working days",
	storeNoticeText: "",
	storeNoticeEnabled: false,
	heroHeadlineLine1: "Inspected",
	heroHeadlineLine1Hidden: false,
	heroHeadlineLine2: "Trusted",
	heroHeadlineLine2Hidden: false,
	heroFloatingProductsEnabled: true,
	heroBadgeText: "We Are Different",
	heroBadgeHidden: false,
	heroVideoWhoWeAreUrl: "",
	heroVideoWhoWeAreHidden: false,
	heroVideoHowWeDeliverUrl: "",
	heroVideoHowWeDeliverHidden: false,
	heroVideoButtonsHidden: false,
	heroBackgroundVideoUrl: "",
	heroBackgroundVideoOpacity: 85,

	lowStockThreshold: 2,

	metaPixelId: "",
	googleAnalyticsId: "",
	googleTagManagerId: "",
	ga4ViaGtm: false,
	tiktokPixelId: "",
	consentBannerEnabled: true,

	customerWhatsAppNotificationsEnabled: true,
	customerMsgPackedEnabled: false,
	customerMsgPlaced: DEFAULT_CUSTOMER_ORDER_MESSAGES.placed,
	customerMsgConfirmed: DEFAULT_CUSTOMER_ORDER_MESSAGES.confirmed,
	customerMsgPacked: DEFAULT_CUSTOMER_ORDER_MESSAGES.packed,
	customerMsgDispatched: DEFAULT_CUSTOMER_ORDER_MESSAGES.dispatched,
	customerMsgDelivered: DEFAULT_CUSTOMER_ORDER_MESSAGES.delivered,
	customerMsgCancelled: DEFAULT_CUSTOMER_ORDER_MESSAGES.cancelled,
	customerMsgRefunded: DEFAULT_CUSTOMER_ORDER_MESSAGES.refunded,

	couriersJson: DEFAULT_COURIERS_JSON,
	orderPrepSlaText: "Within 2 hours",
	courierDeliverySlaText: "2–4 working days",
	pickupReadySlaText: "Same day",
};

/** Prefix used on every `Setting.key` that backs a `StoreSettings` field. */
export const STORE_SETTING_KEY_PREFIX = "store.";

/** Stable list of every managed key, derived from the defaults to stay in sync. */
export const STORE_SETTING_KEYS = Object.keys(STORE_SETTING_DEFAULTS) as Array<keyof StoreSettings>;

/**
 * The only settings the browser receives through `StoreSettingsProvider`
 * (`useStoreSettings()` in client components of both apps). Everything else
 * — customer message templates, policy HTML, COD-safety thresholds, marketing
 * tag config, hero copy — is read on the server and passed as props, so it
 * never ships in every page's RSC payload. Add a key here only when a client
 * component actually reads it.
 */
export const CLIENT_STORE_SETTING_KEYS = [
	// branding / identity
	"siteName",
	"siteTagline",
	"publicSiteUrl",
	"brandLogoLight",
	"brandLogoDark",
	// contact + pickup
	"supportPhone",
	"whatsappNumber",
	"storeAddressLine1",
	"storeHours",
	"socialTiktok",
	// notice banner
	"storeNoticeEnabled",
	"storeNoticeText",
	// checkout: delivery, payment, loyalty
	"moneybackDays",
	"globalDeliveryNote",
	"freeDeliveryThresholdRupees",
	"courierFlatFeeRupees",
	"loyaltyEarnPercent",
	"paymentBankTransferEnabled",
	"paymentCodEnabled",
	"codSurchargePercent",
	"bankName",
	"bankAccountTitle",
	"bankAccountNumber",
	"bankIban",
	"paymentBankTransferNote",
	"paymentCodNote",
	// fulfilment (tracking links + success-page SLA copy)
	"couriersJson",
	"orderPrepSlaText",
	"courierDeliverySlaText",
	"pickupReadySlaText",
] as const satisfies ReadonlyArray<keyof StoreSettings>;

export type ClientStoreSettingKey = (typeof CLIENT_STORE_SETTING_KEYS)[number];

/** Settings subset that is safe and sufficient to serialize to client components. */
export type ClientStoreSettings = Pick<StoreSettings, ClientStoreSettingKey>;

/** Copy only the client allowlist out of full settings (for `StoreSettingsProvider`). */
export function toClientStoreSettings(settings: ClientStoreSettings): ClientStoreSettings {
	const out = {} as Record<ClientStoreSettingKey, unknown>;
	for (const key of CLIENT_STORE_SETTING_KEYS) {
		out[key] = settings[key];
	}
	return out as ClientStoreSettings;
}

export const CLIENT_STORE_SETTING_DEFAULTS: ClientStoreSettings = toClientStoreSettings(STORE_SETTING_DEFAULTS);

/**
 * Maps a `StoreSettings` field to the Mongo `Setting.group` it belongs to.
 * Used by the admin UI for tabbed editing and by the API for filtering.
 */
export const STORE_SETTING_GROUPS = {
	urls: ["publicSiteUrl"] as const,
	branding: ["siteName", "siteTagline", "brandLogoLight", "brandLogoDark", "brandFaviconLight", "brandFaviconDark"] as const,
	contact: ["supportPhone", "supportLandline", "supportEmail", "whatsappNumber"] as const,
	address: ["storeAddressLine1", "storeAddressLine2", "storeHours", "legalBusinessName", "businessTaxId"] as const,
	notices: [
		"globalDeliveryNote",
		"storeNoticeText",
		"storeNoticeEnabled",
		"heroHeadlineLine1",
		"heroHeadlineLine1Hidden",
		"heroHeadlineLine2",
		"heroHeadlineLine2Hidden",
		"heroFloatingProductsEnabled",
		"heroBadgeText",
		"heroBadgeHidden",
		"heroVideoWhoWeAreUrl",
		"heroVideoWhoWeAreHidden",
		"heroVideoHowWeDeliverUrl",
		"heroVideoHowWeDeliverHidden",
		"heroVideoButtonsHidden",
		"heroBackgroundVideoUrl",
		"heroBackgroundVideoOpacity",
	] as const,
	social: ["socialFacebook", "socialInstagram", "socialTiktok", "socialYoutube", "socialGoogleMaps", "googleBusinessProfileUrl"] as const,
	policy: ["defaultWarrantyMonths", "moneybackDays", "returnPolicyHtml", "privacyPolicyHtml", "termsPolicyHtml", "warrantyPolicyHtml", "shippingPolicyHtml"] as const,
	delivery: ["freeDeliveryThresholdRupees", "courierFlatFeeRupees"] as const,
	loyalty: ["loyaltyEarnPercent", "loyaltyPointsExpiryMonths"] as const,
	payments: [
		"paymentBankTransferEnabled",
		"paymentCodEnabled",
		"codSurchargePercent",
		"bankName",
		"bankAccountTitle",
		"bankAccountNumber",
		"bankIban",
		"paymentBankTransferNote",
		"paymentCodNote",
	] as const,
	codSafety: ["codMaxOrderRupees", "codAdvanceRupees", "codAdvancePercent", "codConfirmationHours", "rtoWarningThreshold", "rtoRequireAdvance"] as const,
	inventory: ["lowStockThreshold"] as const,
	marketing: ["metaPixelId", "googleAnalyticsId", "googleTagManagerId", "ga4ViaGtm", "tiktokPixelId", "consentBannerEnabled"] as const,
	notifications: [
		"customerWhatsAppNotificationsEnabled",
		"customerMsgPackedEnabled",
		"customerMsgPlaced",
		"customerMsgConfirmed",
		"customerMsgPacked",
		"customerMsgDispatched",
		"customerMsgDelivered",
		"customerMsgCancelled",
		"customerMsgRefunded",
	] as const,
	fulfilment: ["couriersJson", "orderPrepSlaText", "courierDeliverySlaText", "pickupReadySlaText"] as const,
} satisfies Record<string, ReadonlyArray<keyof StoreSettings>>;

type StoreSettingGroup = keyof typeof STORE_SETTING_GROUPS;

/** Convert `siteName` → `store.siteName` (the actual Mongo key). */
export function toStoreSettingKey(field: keyof StoreSettings): string {
	return `${STORE_SETTING_KEY_PREFIX}${field}`;
}

/** Reverse of `toStoreSettingKey`; returns `null` for unrelated keys. */
export function fromStoreSettingKey(key: string): keyof StoreSettings | null {
	if (!key.startsWith(STORE_SETTING_KEY_PREFIX)) {
		return null;
	}
	const stripped = key.slice(STORE_SETTING_KEY_PREFIX.length);
	return stripped in STORE_SETTING_DEFAULTS ? (stripped as keyof StoreSettings) : null;
}

/** Find which group a managed field belongs to (used by serializers). */
export function groupForField(field: keyof StoreSettings): StoreSettingGroup {
	for (const [group, fields] of Object.entries(STORE_SETTING_GROUPS) as Array<[StoreSettingGroup, ReadonlyArray<keyof StoreSettings>]>) {
		if (fields.includes(field)) {
			return group;
		}
	}
	// Defensive — every key in STORE_SETTING_DEFAULTS is also in STORE_SETTING_GROUPS,
	// so this branch is unreachable unless the two lists drift apart.
	throw new Error(`Field "${field}" is not assigned to a settings group.`);
}

/**
 * Coerces a raw value coming back from Mongo into the typed value expected by
 * `StoreSettings`. Returns `null` if the value can't be safely coerced — the
 * caller should then fall back to the default.
 */
export function coerceStoreSettingValue<K extends keyof StoreSettings>(field: K, raw: unknown): StoreSettings[K] | null {
	const expected = typeof STORE_SETTING_DEFAULTS[field];
	if (expected === "number") {
		if (typeof raw === "number" && Number.isFinite(raw)) {
			return raw as StoreSettings[K];
		}
		if (typeof raw === "string") {
			const parsed = Number(raw);
			if (Number.isFinite(parsed)) {
				return parsed as StoreSettings[K];
			}
		}
		return null;
	}
	if (expected === "string") {
		if (typeof raw === "string") {
			return raw as StoreSettings[K];
		}
		return null;
	}
	if (expected === "boolean") {
		if (typeof raw === "boolean") {
			return raw as StoreSettings[K];
		}
		// Mongo can hand back stringified booleans from older docs and the admin
		// form sends real booleans, so coerce both rather than refusing the save.
		if (raw === "true") return true as StoreSettings[K];
		if (raw === "false") return false as StoreSettings[K];
		return null;
	}
	return null;
}
