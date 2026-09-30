import { describe, expect, it } from "vitest";

import { sanitizePolicyHtmlServer } from "./sanitizePolicyHtmlServer";
import {
	ANALYTICS_RETENTION_DAYS,
	buildPolicyTemplateVariables,
	DEFAULT_PRIVACY_POLICY_HTML,
	hasPolicyContent,
	POLICY_DOCUMENTS,
	policyBySlug,
	policyPath,
	policyPlainText,
	renderPolicyTemplate,
} from "./policies";
import { CLIENT_STORE_SETTING_KEYS, STORE_SETTING_DEFAULTS, STORE_SETTING_GROUPS, toClientStoreSettings } from "./storeSettings";

const baseInput = {
	siteName: "Demo Store",
	moneybackDays: 7,
	defaultWarrantyMonths: 3,
	globalDeliveryNote: "2 to 3 working days",
	courierFlatFee: "Rs 500",
	freeDeliveryThreshold: "Rs 20,000",
	enabledMarketingTags: [] as string[],
	aiChatProvider: null,
};

describe("policy registry", () => {
	it("maps every slug to a store setting in the policy group", () => {
		for (const doc of POLICY_DOCUMENTS) {
			expect(policyBySlug(doc.slug)).toBe(doc);
			expect(policyPath(doc.slug)).toBe(`/policies/${doc.slug}`);
			expect(STORE_SETTING_GROUPS.policy as readonly string[]).toContain(doc.field);
			expect(typeof STORE_SETTING_DEFAULTS[doc.field]).toBe("string");
		}
		expect(policyBySlug("nope")).toBeNull();
	});

	it("ships non-empty defaults that survive server sanitization", () => {
		for (const doc of POLICY_DOCUMENTS) {
			const html = STORE_SETTING_DEFAULTS[doc.field];
			expect(hasPolicyContent(html)).toBe(true);
			expect(policyPlainText(sanitizePolicyHtmlServer(html))).toBe(policyPlainText(html));
		}
	});

	it("privacy default no longer claims a blanket 'we do not sell' without disclosures", () => {
		expect(DEFAULT_PRIVACY_POLICY_HTML).toContain("{{marketingTagsSentence}}");
		expect(DEFAULT_PRIVACY_POLICY_HTML).toContain("{{aiChatSentence}}");
		expect(DEFAULT_PRIVACY_POLICY_HTML).toContain("{{analyticsRetentionDays}}");
	});
});

describe("hasPolicyContent", () => {
	it("treats markup-only documents as empty", () => {
		expect(hasPolicyContent("<p></p><p>&nbsp;</p>")).toBe(false);
		expect(hasPolicyContent("")).toBe(false);
		expect(hasPolicyContent(null)).toBe(false);
		expect(hasPolicyContent("<p>Hi</p>")).toBe(true);
	});
});

describe("renderPolicyTemplate", () => {
	it("fills known tokens as escaped text and drops unknown ones", () => {
		expect(renderPolicyTemplate("<p>{{ siteName }} · {{unknown}}</p>", { siteName: "A&B <x>" })).toBe("<p>A&amp;B &lt;x&gt; · </p>");
	});

	it("renders the default privacy policy with live values", () => {
		const vars = buildPolicyTemplateVariables({ ...baseInput, enabledMarketingTags: ["Meta Pixel", "Google Analytics 4"], aiChatProvider: "OpenAI" });
		const html = renderPolicyTemplate(DEFAULT_PRIVACY_POLICY_HTML, vars);
		expect(html).not.toMatch(/\{\{/);
		expect(html).toContain(`${ANALYTICS_RETENTION_DAYS} days`);
		expect(html).toContain("Meta Pixel and Google Analytics 4");
		expect(html).toContain("powered by OpenAI");
	});
});

describe("buildPolicyTemplateVariables", () => {
	it("describes a store without tags or AI chat honestly", () => {
		const vars = buildPolicyTemplateVariables(baseInput);
		expect(vars.marketingTagsSentence).toMatch(/No third-party/);
		expect(vars.aiChatSentence).toMatch(/switched off/);
		expect(vars.legalName).toBe("Demo Store");
		expect(vars.contactLine).toMatch(/footer/);
	});

	it("prefers the legal name and lists configured contacts", () => {
		const vars = buildPolicyTemplateVariables({ ...baseInput, legalBusinessName: "Demo Traders (Pvt) Ltd", supportEmail: "help@example.com", whatsappNumber: "923001234567" });
		expect(vars.legalName).toBe("Demo Traders (Pvt) Ltd");
		expect(vars.contactLine).toBe("WhatsApp 923001234567 and email help@example.com");
	});
});

describe("toClientStoreSettings", () => {
	it("keeps only the client allowlist — no policy HTML or message templates", () => {
		const slim = toClientStoreSettings(STORE_SETTING_DEFAULTS) as Record<string, unknown>;
		expect(Object.keys(slim).sort()).toEqual([...CLIENT_STORE_SETTING_KEYS].sort());
		for (const doc of POLICY_DOCUMENTS) expect(slim).not.toHaveProperty(doc.field);
		expect(slim).not.toHaveProperty("customerMsgDelivered");
		expect(slim.siteName).toBe(STORE_SETTING_DEFAULTS.siteName);
	});
});
