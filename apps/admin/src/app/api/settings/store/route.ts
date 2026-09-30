/**
 * Typed bulk read/write for the canonical `StoreSettings` shape (siteName,
 * support contacts, social links, policy thresholds). Sits alongside the
 * key-value `/api/settings` endpoint — that one keeps stretching to anything
 * key-value, this one is what the admin UI actually drives.
 *
 * GET   → returns merged settings (DB overrides layered on factory defaults).
 * PUT   → accepts a partial `StoreSettings` body, validates each field
 *         against its expected runtime type, persists overrides, and
 *         invalidates the in-process cache so the next read is fresh.
 */
import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { recordActivity } from "@/lib/services/activityLog";
import { connectDB, getStoreSettings, handleMongoError, invalidateStoreSettingsCache, Setting } from "@store/db";
import {
	badRequest,
	coerceStoreSettingValue,
	groupForField,
	isValidWhatsappNumber,
	normalizeWhatsappNumber,
	ok,
	POLICY_HTML_MAX_LENGTH,
	sanitizePolicyHtmlServer,
	isPolicyHtmlField,
	parseBody,
	STORE_SETTING_DEFAULTS,
	STORE_SETTING_KEYS,
	toStoreSettingKey,
	type StoreSettings,
	CUSTOMER_MESSAGE_MAX_CHARS,
	CUSTOMER_MESSAGE_SETTING_FIELDS,
	findUnknownPlaceholders,
	parseCourierList,
	serializeCourierList,
	validateCourierList,
	formatStoreNumber,
} from "@store/shared";

const LOW_STOCK_THRESHOLD_MAX = 1000;
/** Success-page timing snippets ("Within 2 hours", "2–4 working days"). */
const SLA_TEXT_MAX_LENGTH = 60;
const CUSTOMER_MESSAGE_TEMPLATE_FIELDS: ReadonlySet<keyof StoreSettings> = new Set(Object.values(CUSTOMER_MESSAGE_SETTING_FIELDS));
/** Whole-number bounds for the COD safety settings (Settings → Payments → COD safety). */
const COD_SAFETY_NUMBER_RANGES = {
	codMaxOrderRupees: { label: "COD order cap", max: 100_000_000 },
	codAdvanceRupees: { label: "COD advance", max: 100_000_000 },
	codAdvancePercent: { label: "COD advance %", max: 100 },
	codConfirmationHours: { label: "COD confirmation hours", max: 336 },
	rtoWarningThreshold: { label: "RTO warning threshold", max: 100 },
} as const satisfies Partial<Record<keyof StoreSettings, { label: string; max: number }>>;
const LEGAL_NAME_MAX_LENGTH = 160;
const TAX_ID_MAX_LENGTH = 40;
/** Ten years — anything longer is effectively "never" and should be 0. */
const LOYALTY_EXPIRY_MONTHS_MAX = 120;
const META_PIXEL_REGEX = /^\d{6,20}$/;
const GA_REGEX = /^G-[A-Z0-9]{4,20}$/;
const GTM_REGEX = /^GTM-[A-Z0-9]{4,12}$/;
const TIKTOK_PIXEL_REGEX = /^[A-Z0-9]{16,40}$/;

export async function GET() {
	const { response } = await requireSession("settings_view");
	if (response) {
		return response;
	}

	const settings = await getStoreSettings();
	return ok({ settings });
}

type PutBody = Partial<Record<keyof StoreSettings, unknown>>;

export async function PUT(request: Request) {
	const { actor, response } = await requireSession("settings_update");
	if (response) {
		return response;
	}

	const body = await parseBody<PutBody>(request);
	if (body instanceof Response) {
		return body;
	}

	const updates: Array<{ field: keyof StoreSettings; value: StoreSettings[keyof StoreSettings] }> = [];
	for (const field of STORE_SETTING_KEYS) {
		if (!(field in body)) {
			continue;
		}
		const raw = body[field];
		const coerced = coerceStoreSettingValue(field, raw);
		if (coerced === null) {
			const expectedType = typeof STORE_SETTING_DEFAULTS[field];
			return badRequest(`"${field}" must be a ${expectedType}.`);
		}
		let value: StoreSettings[keyof StoreSettings] = coerced;
		if (field === "publicSiteUrl") {
			const trimmed = typeof coerced === "string" ? coerced.trim() : "";
			if (trimmed.length > 0) {
				try {
					const url = new URL(trimmed);
					if (url.protocol !== "http:" && url.protocol !== "https:") {
						return badRequest("Storefront URL must start with http:// or https://.");
					}
				} catch {
					return badRequest("Storefront URL must be a valid URL (e.g. https://example.com).");
				}
			}
			value = trimmed.replace(/\/$/, "") as StoreSettings[keyof StoreSettings];
		}
		if (field === "heroBackgroundVideoOpacity") {
			const numeric = typeof coerced === "number" ? coerced : Number(coerced);
			if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100) {
				return badRequest("Video opacity must be between 0 and 100%.");
			}
			value = Math.round(numeric) as StoreSettings[keyof StoreSettings];
		}
		if (field === "lowStockThreshold") {
			const numeric = typeof coerced === "number" ? coerced : Number(coerced);
			if (!Number.isFinite(numeric) || numeric < 0 || numeric > LOW_STOCK_THRESHOLD_MAX) {
				return badRequest("Low-stock threshold must be between 0 and 1000.");
			}
			value = Math.floor(numeric) as StoreSettings[keyof StoreSettings];
		}
		if (field === "loyaltyPointsExpiryMonths") {
			const numeric = typeof coerced === "number" ? coerced : Number(coerced);
			if (!Number.isFinite(numeric) || numeric < 0 || numeric > LOYALTY_EXPIRY_MONTHS_MAX) {
				return badRequest(`Points expiry must be between 0 (never) and ${LOYALTY_EXPIRY_MONTHS_MAX} months.`);
			}
			value = Math.floor(numeric) as StoreSettings[keyof StoreSettings];
		}
		if (field === "googleBusinessProfileUrl") {
			const trimmed = typeof coerced === "string" ? coerced.trim() : "";
			if (trimmed.length > 0) {
				try {
					const url = new URL(trimmed);
					if (url.protocol !== "https:") {
						return badRequest("Google Business Profile link must start with https://.");
					}
				} catch {
					return badRequest("Google Business Profile link must be a valid URL.");
				}
			}
			value = trimmed as StoreSettings[keyof StoreSettings];
		}
		if (field === "couriersJson") {
			let parsedCouriers: unknown;
			try {
				parsedCouriers = JSON.parse(typeof coerced === "string" && coerced.trim() ? coerced : "[]");
			} catch {
				return badRequest("Couriers must be a valid list.");
			}
			const courierError = validateCourierList(parsedCouriers);
			if (courierError) {
				return badRequest(courierError);
			}
			value = serializeCourierList(parseCourierList(JSON.stringify(parsedCouriers))) as StoreSettings[keyof StoreSettings];
		}
		if (CUSTOMER_MESSAGE_TEMPLATE_FIELDS.has(field)) {
			const trimmed = typeof coerced === "string" ? coerced.trim() : "";
			if (trimmed.length > CUSTOMER_MESSAGE_MAX_CHARS) {
				return badRequest(`Message templates must be at most ${formatStoreNumber(CUSTOMER_MESSAGE_MAX_CHARS)} characters.`);
			}
			const unknownPlaceholders = findUnknownPlaceholders(trimmed);
			if (unknownPlaceholders.length > 0) {
				return badRequest(`Unknown placeholder ${unknownPlaceholders.map((name) => `{{${name}}}`).join(", ")} — use one from the list under the template.`);
			}
			value = trimmed as StoreSettings[keyof StoreSettings];
		}
		if (field === "orderPrepSlaText" || field === "courierDeliverySlaText" || field === "pickupReadySlaText") {
			const trimmed = typeof coerced === "string" ? coerced.trim() : "";
			if (trimmed.length > SLA_TEXT_MAX_LENGTH) {
				return badRequest(`Timing text must be at most ${SLA_TEXT_MAX_LENGTH} characters.`);
			}
			value = trimmed as StoreSettings[keyof StoreSettings];
		}
		if (field === "courierFlatFeeRupees") {
			const numeric = typeof coerced === "number" ? coerced : Number(coerced);
			if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100_000) {
				return badRequest("Courier flat fee must be between 0 and 100,000.");
			}
			value = Math.floor(numeric) as StoreSettings[keyof StoreSettings];
		}
		const codSafetyRange = COD_SAFETY_NUMBER_RANGES[field as keyof typeof COD_SAFETY_NUMBER_RANGES];
		if (codSafetyRange) {
			const numeric = typeof coerced === "number" ? coerced : Number(coerced);
			if (!Number.isFinite(numeric) || numeric < 0 || numeric > codSafetyRange.max) {
				return badRequest(`${codSafetyRange.label} must be between 0 and ${formatStoreNumber(codSafetyRange.max)}.`);
			}
			value = Math.floor(numeric) as StoreSettings[keyof StoreSettings];
		}
		if (field === "metaPixelId") {
			const trimmed = typeof coerced === "string" ? coerced.trim() : "";
			if (trimmed.length > 0 && !META_PIXEL_REGEX.test(trimmed)) {
				return badRequest("Meta Pixel ID must be 6–20 digits (no letters or dashes).");
			}
			value = trimmed as StoreSettings[keyof StoreSettings];
		}
		if (field === "googleAnalyticsId") {
			const trimmed = typeof coerced === "string" ? coerced.trim().toUpperCase() : "";
			if (trimmed.length > 0 && !GA_REGEX.test(trimmed)) {
				return badRequest('Google Analytics ID must look like "G-XXXXXXXXXX".');
			}
			value = trimmed as StoreSettings[keyof StoreSettings];
		}
		if (field === "googleTagManagerId") {
			const trimmed = typeof coerced === "string" ? coerced.trim().toUpperCase() : "";
			if (trimmed.length > 0 && !GTM_REGEX.test(trimmed)) {
				return badRequest('Google Tag Manager ID must look like "GTM-XXXXXX".');
			}
			value = trimmed as StoreSettings[keyof StoreSettings];
		}
		if (field === "tiktokPixelId") {
			const trimmed = typeof coerced === "string" ? coerced.trim().toUpperCase() : "";
			if (trimmed.length > 0 && !TIKTOK_PIXEL_REGEX.test(trimmed)) {
				return badRequest("TikTok Pixel ID must be 16–40 alphanumeric characters.");
			}
			value = trimmed as StoreSettings[keyof StoreSettings];
		}
		if (field === "whatsappNumber") {
			const digits = normalizeWhatsappNumber(typeof coerced === "string" ? coerced : "");
			if (digits.length > 0 && !isValidWhatsappNumber(digits)) {
				return badRequest("WhatsApp number must be 10–15 digits (country code first, no plus or spaces).");
			}
			value = digits as StoreSettings[keyof StoreSettings];
		}
		if (isPolicyHtmlField(field)) {
			const trimmed = typeof coerced === "string" ? coerced.trim() : "";
			if (trimmed.length > POLICY_HTML_MAX_LENGTH) {
				return badRequest(`Policy HTML must be at most ${formatStoreNumber(POLICY_HTML_MAX_LENGTH)} characters.`);
			}
			// Sanitize before persisting — the storefront and the admin editor
			// both render this HTML.
			value = sanitizePolicyHtmlServer(trimmed) as StoreSettings[keyof StoreSettings];
		}
		if (field === "legalBusinessName" || field === "businessTaxId") {
			const trimmed = typeof coerced === "string" ? coerced.trim() : "";
			const max = field === "legalBusinessName" ? LEGAL_NAME_MAX_LENGTH : TAX_ID_MAX_LENGTH;
			if (trimmed.length > max) {
				return badRequest(`${field === "legalBusinessName" ? "Legal business name" : "Tax ID"} must be at most ${max} characters.`);
			}
			value = trimmed as StoreSettings[keyof StoreSettings];
		}
		updates.push({ field, value });
	}

	if (updates.length === 0) {
		return badRequest("No recognised settings fields supplied.");
	}

	await connectDB();
	try {
		await Promise.all(
			updates.map(({ field, value }) =>
				Setting.findOneAndUpdate(
					{ key: toStoreSettingKey(field) },
					{
						$set: {
							key: toStoreSettingKey(field),
							value,
							group: groupForField(field),
							updatedBy: actor.id,
						},
					},
					{ upsert: true, runValidators: true, setDefaultsOnInsert: true },
				),
			),
		);

		invalidateStoreSettingsCache();
		// Store settings drive the storefront chrome (site name, header
		// copy, social links, contact info) and the admin chrome's brand
		// strip. Bust both caches so the next page render reads the new
		// values instead of stale ones.
		bustAdminCaches([STOREFRONT_TAGS.settings, STOREFRONT_TAGS.all]);

		await recordActivity({
			actor,
			action: "updated",
			resourceType: "settings",
			resourceId: "store",
			resourceLabel: "Store settings",
			detail: updates.map(({ field }) => field).join(", "),
		});

		const settings = await getStoreSettings();
		return ok({ settings });
	} catch (error) {
		return handleMongoError(error);
	}
}
