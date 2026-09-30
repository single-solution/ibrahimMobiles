import { describe, expect, it } from "vitest";

import {
	ACCEPT_ALL_CONSENT,
	consentBootstrapScript,
	CONSENT_COOKIE_VALUE_PATTERN,
	effectiveConsent,
	googleConsentSignals,
	isConsentRequired,
	parseConsent,
	readConsentFromCookieHeader,
	REJECT_ALL_CONSENT,
	serializeConsent,
} from "./consent";

describe("consent cookie", () => {
	it("round-trips a choice", () => {
		const raw = serializeConsent({ analytics: true, marketing: false }, 1_700_000_000);
		expect(raw).toBe("v1.a1.m0.1700000000");
		expect(new RegExp(CONSENT_COOKIE_VALUE_PATTERN).test(raw)).toBe(true);
		expect(parseConsent(raw)).toEqual({ version: 1, analytics: true, marketing: false, decidedAt: 1_700_000_000 });
	});

	it("rejects malformed or foreign-version values", () => {
		expect(parseConsent(undefined)).toBeNull();
		expect(parseConsent("")).toBeNull();
		expect(parseConsent("v2.a1.m1.1")).toBeNull();
		expect(parseConsent("v1.a2.m1.1")).toBeNull();
		expect(parseConsent("%E0%A4%A")).toBeNull();
	});

	it("reads the cookie out of a header string", () => {
		expect(readConsentFromCookieHeader("a=1; consent=v1.a0.m1.5; b=2")?.marketing).toBe(true);
		expect(readConsentFromCookieHeader("xconsent=v1.a1.m1.5")).toBeNull();
		expect(readConsentFromCookieHeader(null)).toBeNull();
	});
});

describe("Consent Mode signals", () => {
	it("maps marketing to ad_* and analytics to analytics_storage", () => {
		expect(googleConsentSignals({ analytics: true, marketing: false })).toEqual({
			ad_storage: "denied",
			ad_user_data: "denied",
			ad_personalization: "denied",
			analytics_storage: "granted",
		});
		expect(Object.values(googleConsentSignals(ACCEPT_ALL_CONSENT)).every((value) => value === "granted")).toBe(true);
	});
});

describe("effectiveConsent", () => {
	it("denies until decided when the banner is active", () => {
		const config = { bannerEnabled: true, hasTags: true };
		expect(isConsentRequired(config)).toBe(true);
		expect(effectiveConsent(config, null)).toEqual(REJECT_ALL_CONSENT);
		expect(effectiveConsent(config, parseConsent("v1.a1.m0.1"))).toEqual({ analytics: true, marketing: false });
	});

	it("grants everything when the banner is off or nothing needs gating", () => {
		expect(effectiveConsent({ bannerEnabled: false, hasTags: true }, null)).toEqual(ACCEPT_ALL_CONSENT);
		expect(isConsentRequired({ bannerEnabled: true, hasTags: false })).toBe(false);
	});
});

describe("consentBootstrapScript", () => {
	function run(script: string, cookie: string) {
		const calls: unknown[][] = [];
		const win: Record<string, unknown> = { dataLayer: { push: (args: unknown) => calls.push(Array.from(args as ArrayLike<unknown>)) } };
		new Function("window", "document", script)(win, { cookie });
		return { calls, win };
	}

	it("defaults to denied and applies a stored choice", () => {
		const script = consentBootstrapScript({ consentRequired: true, tags: { ga4: true, gtm: false, meta: true, tiktok: false } });
		const { calls, win } = run(script, "consent=v1.a1.m0.1700000000");
		expect(calls[0]?.[0]).toBe("consent");
		expect(calls[0]?.[1]).toBe("default");
		expect((calls[0]?.[2] as Record<string, string>).ad_storage).toBe("denied");
		expect(calls[1]?.[1]).toBe("update");
		expect((calls[1]?.[2] as Record<string, string>).analytics_storage).toBe("granted");
		expect((calls[1]?.[2] as Record<string, string>).ad_storage).toBe("denied");
		expect(win.__storeTags).toEqual({ ga4: true, gtm: false, meta: true, tiktok: false, ga4ViaGtm: false });
		expect(win.__storeConsentRequired).toBe(true);
	});

	it("grants by default when consent is not required", () => {
		const script = consentBootstrapScript({ consentRequired: false, tags: { ga4: true, gtm: true, meta: false, tiktok: false } });
		const { calls } = run(script, "");
		expect(calls).toHaveLength(1);
		expect((calls[0]?.[2] as Record<string, string>).analytics_storage).toBe("granted");
	});
});
