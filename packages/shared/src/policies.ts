/**
 * Customer policy documents — privacy, terms, returns, warranty, shipping.
 *
 * Each document is a sanitized HTML store setting (admin: Settings →
 * Policies) rendered on the storefront at `/policies/{slug}`, linked from
 * the footer and checkout. Factory defaults live here so the storefront
 * always has accurate copy before an admin edits anything.
 *
 * Templates: policy HTML may contain `{{token}}` placeholders that are
 * filled at render time from live settings (`renderPolicyTemplate`) — so
 * the default text keeps quoting the real moneyback window, warranty,
 * retention periods and enabled tags even after an admin changes them.
 * Values are always inserted as escaped text, never as markup.
 */

/** Raw analytics rows (`AnalyticsEvent`) are TTL-deleted after this many days. */
export const ANALYTICS_RETENTION_DAYS = 90;
/** A back-in-stock / price-drop alert is TTL-deleted this many days after it was sent. */
export const STOCK_ALERT_RETENTION_DAYS_AFTER_NOTIFY = 90;
/** Pending (never-sent) alerts expire after this many days so the collection stays bounded. */
export const STOCK_ALERT_PENDING_MAX_DAYS = 365;

export const POLICY_DOCUMENTS = [
	{
		slug: "privacy",
		field: "privacyPolicyHtml",
		title: "Privacy policy",
		summary: "What we collect, why, who processes it, how long we keep it and your choices.",
	},
	{
		slug: "terms",
		field: "termsPolicyHtml",
		title: "Terms & conditions",
		summary: "The terms that apply when you browse the store and place an order.",
	},
	{
		slug: "returns",
		field: "returnPolicyHtml",
		title: "Returns & refunds",
		summary: "How the moneyback window works and how refunds are processed.",
	},
	{
		slug: "warranty",
		field: "warrantyPolicyHtml",
		title: "Warranty policy",
		summary: "What the store warranty covers, how long it lasts and how to claim it.",
	},
	{
		slug: "shipping",
		field: "shippingPolicyHtml",
		title: "Shipping & delivery",
		summary: "Delivery times, courier fees, free-delivery threshold and store pickup.",
	},
] as const;

export type PolicyDocument = (typeof POLICY_DOCUMENTS)[number];
export type PolicySlug = PolicyDocument["slug"];
export type PolicyHtmlField = PolicyDocument["field"];

export const POLICY_HTML_FIELDS: readonly PolicyHtmlField[] = POLICY_DOCUMENTS.map((doc) => doc.field);

export function policyBySlug(slug: string): PolicyDocument | null {
	return POLICY_DOCUMENTS.find((doc) => doc.slug === slug) ?? null;
}

export function isPolicyHtmlField(field: string): field is PolicyHtmlField {
	return (POLICY_HTML_FIELDS as readonly string[]).includes(field);
}

/** Storefront path of a policy page, e.g. `/policies/privacy`. */
export function policyPath(slug: PolicySlug): string {
	return `/policies/${slug}`;
}

/** Visible text of an HTML fragment (tags stripped, entities for spaces/amp decoded, whitespace collapsed). */
export function policyPlainText(html: string): string {
	return html
		.replace(/<[^>]*>/g, " ")
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#39;|&rsquo;|&lsquo;/gi, "'")
		.replace(/\s+/g, " ")
		.trim();
}

/** True when the document has any visible text (an empty `<p></p>` counts as empty). */
export function hasPolicyContent(html: string | null | undefined): boolean {
	return policyPlainText(html ?? "").length > 0;
}

const TOKEN_PATTERN = /\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g;

function escapeHtmlText(value: string): string {
	return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * Fill `{{token}}` placeholders with escaped text. Unknown tokens render as
 * an empty string so a stray placeholder never leaks into customer copy.
 */
export function renderPolicyTemplate(html: string, variables: Readonly<Record<string, string | number | undefined>>): string {
	return html.replace(TOKEN_PATTERN, (_match, name: string) => {
		const value = variables[name];
		return value === undefined || value === null ? "" : escapeHtmlText(String(value));
	});
}

/** Tokens the default policy copy uses — shown as a hint in the admin editor. */
export const POLICY_TEMPLATE_TOKENS = {
	siteName: "Store name",
	legalName: "Legal business name (falls back to the store name)",
	moneybackDays: "Moneyback window in days",
	warrantyMonths: "Default warranty in months",
	deliveryNote: "Delivery time note",
	courierFee: "Flat courier fee",
	freeDeliveryThreshold: "Free-delivery threshold",
	contactLine: "Support phone / WhatsApp / email, as configured",
	analyticsRetentionDays: "Days first-party analytics are kept",
	stockAlertRetentionDays: "Days a stock / price alert is kept after it is sent",
	marketingTagsSentence: "Which advertising / measurement tags are enabled",
	aiChatSentence: "Whether the AI chat assistant is on and which provider processes it",
} as const;

export type PolicyTemplateToken = keyof typeof POLICY_TEMPLATE_TOKENS;

export interface PolicyTemplateInput {
	siteName: string;
	legalBusinessName?: string;
	moneybackDays: number;
	defaultWarrantyMonths: number;
	globalDeliveryNote: string;
	courierFlatFee: string;
	freeDeliveryThreshold: string;
	supportPhone?: string;
	supportEmail?: string;
	whatsappNumber?: string;
	/** Human names of the enabled tags, e.g. `["Google Analytics 4", "Meta Pixel"]`. */
	enabledMarketingTags: readonly string[];
	/** Human name of the AI provider when the chat assistant is on (`null` = off). */
	aiChatProvider: string | null;
}

function joinHuman(items: readonly string[]): string {
	if (items.length <= 1) return items[0] ?? "";
	return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Build the token → value map for `renderPolicyTemplate` from live settings. */
export function buildPolicyTemplateVariables(input: PolicyTemplateInput): Record<PolicyTemplateToken, string> {
	const contactParts = [
		input.whatsappNumber?.trim() ? `WhatsApp ${input.whatsappNumber.trim()}` : "",
		input.supportPhone?.trim() ? `phone ${input.supportPhone.trim()}` : "",
		input.supportEmail?.trim() ? `email ${input.supportEmail.trim()}` : "",
	].filter(Boolean);
	const tags = input.enabledMarketingTags.filter((tag) => tag.trim());
	return {
		siteName: input.siteName,
		legalName: input.legalBusinessName?.trim() || input.siteName,
		moneybackDays: String(Math.max(0, Math.round(input.moneybackDays))),
		warrantyMonths: String(Math.max(0, Math.round(input.defaultWarrantyMonths))),
		deliveryNote: input.globalDeliveryNote.trim() || "a few working days",
		courierFee: input.courierFlatFee,
		freeDeliveryThreshold: input.freeDeliveryThreshold,
		contactLine: contactParts.length > 0 ? joinHuman(contactParts) : "the contact details shown in the footer",
		analyticsRetentionDays: String(ANALYTICS_RETENTION_DAYS),
		stockAlertRetentionDays: String(STOCK_ALERT_RETENTION_DAYS_AFTER_NOTIFY),
		marketingTagsSentence:
			tags.length > 0
				? `This store currently uses ${joinHuman(tags)}. Advertising tags (Meta, TikTok) load only after you accept marketing cookies; Google tags run in consent mode and do not set advertising or analytics cookies until you accept. You can change your choice at any time from "Cookie settings" in the footer.`
				: "No third-party advertising or analytics tags are enabled on this store right now. If that changes, they will only run after you accept them in the cookie banner.",
		aiChatSentence: input.aiChatProvider
			? `The chat assistant is powered by ${input.aiChatProvider}: the messages you type (and the product or order context needed to answer) are sent to that provider to generate a reply. Do not share passwords or card numbers in chat.`
			: "The automated chat assistant is currently switched off; chat messages are read only by our staff.",
	};
}

/* ─────────────────────────── factory defaults ─────────────────────────── */

export const DEFAULT_PRIVACY_POLICY_HTML = [
	`<h2>Who we are</h2><p>{{legalName}} ("we") runs this online store. Contact us about your data on {{contactLine}}.</p>`,
	`<h2>What we collect and why</h2><ul>`,
	`<li><strong>Account &amp; orders</strong> — your name, mobile number, city, delivery addresses and order history, to sign you in, fulfil and deliver orders, handle warranty and returns, and keep accounting records.</li>`,
	`<li><strong>Sign-in codes &amp; order updates</strong> — your mobile number is sent to our WhatsApp messaging gateway to deliver one-time sign-in codes and order / stock notifications you ask for. Codes expire within an hour.</li>`,
	`<li><strong>Chat</strong> — messages you send in the store chat, so our team can help you. {{aiChatSentence}}</li>`,
	`<li><strong>Reviews</strong> — the rating and text you submit for delivered items, shown publicly (first name only) after moderation.</li>`,
	`<li><strong>Stock &amp; price alerts</strong> — the mobile number you enter for a back-in-stock or price-drop alert; deleted {{stockAlertRetentionDays}} days after the alert is sent.</li>`,
	`</ul>`,
	`<h2>Store analytics (first-party)</h2><p>To keep the store fast and working, we record aggregate usage on our own servers: pages viewed, time on page, search terms, page-speed measurements, device type, browser, operating system, and approximate city / region / country derived from our hosting network. Visits are grouped by random session and visitor IDs kept in your browser — not by name or phone number. We rely on our legitimate interest in running the store for this, and raw records are deleted automatically after {{analyticsRetentionDays}} days.</p>`,
	`<h2>Cookies, local storage and advertising tags</h2><p>Essential storage keeps you signed in, remembers your cart and wishlist, and stores your cookie choice (the <strong>consent</strong> cookie). Optional categories are off until you choose: <strong>analytics</strong> (Google Analytics / Tag Manager measurement) and <strong>marketing</strong> (Meta and TikTok pixels, Google advertising). {{marketingTagsSentence}}</p>`,
	`<h2>Sharing</h2><p>We share data only with the services needed to run the store — hosting and database, file storage, email and WhatsApp messaging providers, couriers (name, phone and address for delivery), the AI chat provider when enabled, and the advertising / analytics providers you allow. We do not sell your personal data.</p>`,
	`<h2>How long we keep it</h2><ul><li>Orders and invoices — as long as needed for warranty, returns, tax and accounting.</li><li>Analytics — {{analyticsRetentionDays}} days.</li><li>Stock / price alerts — {{stockAlertRetentionDays}} days after sending.</li><li>Sign-in codes — about an hour.</li><li>Account and chat — until you ask us to remove them.</li></ul>`,
	`<h2>Your choices and rights</h2><p>Signed-in customers can download a copy of their data from the account page. To correct, delete or anonymise your account, contact us — we keep order totals needed for accounting but remove your name, phone, addresses, chats, alerts and review text.</p>`,
].join("");

export const DEFAULT_TERMS_POLICY_HTML = [
	`<h2>About these terms</h2><p>These terms apply when you use this store operated by {{legalName}}. By placing an order you agree to them, together with our returns, warranty, shipping and privacy policies.</p>`,
	`<h2>Orders and prices</h2><ul><li>Prices, stock and offers are confirmed when your order is placed; we may cancel an order affected by an obvious pricing or stock error and refund any payment in full.</li><li>Pre-owned items are graded by condition; the grade description on the product page forms part of the item description.</li><li>Bank-transfer orders are held for a limited time until payment is received.</li></ul>`,
	`<h2>Payment</h2><p>We accept the payment methods shown at checkout. Any cash-on-delivery surcharge is shown before you place the order.</p>`,
	`<h2>Delivery, returns and warranty</h2><p>Delivery takes {{deliveryNote}}. You may request a refund within {{moneybackDays}} days of delivery and items carry the warranty stated on the product page (default {{warrantyMonths}} months) — see the dedicated policy pages for details.</p>`,
	`<h2>Your account</h2><p>You sign in with a one-time code sent to your mobile number. Keep access to that number secure; you are responsible for orders placed from your account.</p>`,
	`<h2>Reviews and content</h2><p>Reviews must be honest and about the item you bought. We may decline or remove reviews that are abusive, off-topic or contain personal data.</p>`,
	`<h2>Contact</h2><p>Questions about these terms: {{contactLine}}.</p>`,
].join("");

export const DEFAULT_RETURN_POLICY_HTML = `<h2>Return &amp; moneyback</h2><p>You may request a full refund within <strong>{{moneybackDays}} days</strong> of delivery if the item is unused and in the same condition you received it.</p><ul><li>Contact us on WhatsApp with your order number.</li><li>We arrange pickup or in-store drop-off.</li><li>Refunds are processed to your original payment method once the return is verified.</li></ul>`;

export const DEFAULT_WARRANTY_POLICY_HTML = [
	`<h2>Store warranty</h2><p>Every device comes with the warranty shown on its product page — {{warrantyMonths}} months unless a different period is listed for that grade or variant. The warranty starts on the delivery date.</p>`,
	`<h2>What is covered</h2><ul><li>Hardware faults that were not caused by the user (for example a failing board, speaker, microphone or charging port).</li><li>Repair, replacement with an equivalent device, or a refund if neither is possible.</li></ul>`,
	`<h2>What is not covered</h2><ul><li>Physical or liquid damage, broken screens and signs of opening or third-party repair.</li><li>Battery wear within normal limits, software issues, and accessories.</li></ul>`,
	`<h2>How to claim</h2><p>Contact us on {{contactLine}} with your order number and a short description or video of the fault. We will tell you how to send or bring the device in.</p>`,
].join("");

export const DEFAULT_SHIPPING_POLICY_HTML = [
	`<h2>Delivery times</h2><p>Courier orders usually arrive in {{deliveryNote}} after the order is confirmed (and, for bank transfer, after payment is received).</p>`,
	`<h2>Delivery fees</h2><p>A flat courier fee of {{courierFee}} applies, and delivery is free on orders of {{freeDeliveryThreshold}} or more. The exact fee is shown at checkout before you place the order.</p>`,
	`<h2>Store pickup</h2><p>Choose store pickup at checkout to collect your order in person — we will message you when it is ready.</p>`,
	`<h2>Tracking and problems</h2><p>Your order page shows the latest status. If a parcel arrives damaged or incomplete, do not accept it, or contact us within 24 hours on {{contactLine}}.</p>`,
].join("");
