import { resolvePublicSiteUrl, type StoredImage } from "@store/shared";

import { getStoreSettingsCached, getStorefrontSettingDocsCached } from "@/lib/core/cached";
import { organizationJsonLd, websiteJsonLd, jsonLdScriptContent } from "@/lib/seo/jsonLd";

/** Only admin-configured fields — never invented city / region / postcode. */
interface OrganizationAddressRow {
	street: string;
	city?: string;
	region?: string;
	postalCode?: string;
	country?: string;
}

function optionalTrimmed(value: unknown): string | undefined {
	return asString(value).trim() || undefined;
}

function asString(value: unknown, fallback = ""): string {
	return typeof value === "string" ? value : fallback;
}

function isStoredImage(value: unknown): value is StoredImage {
	if (!value || typeof value !== "object") {
		return false;
	}
	const imageValue = value as Record<string, unknown>;
	return typeof imageValue.blurDataURL === "string" && !!imageValue.variants && typeof (imageValue.variants as Record<string, unknown>).detail === "string";
}

function storedImageDetail(value: unknown): string {
	return isStoredImage(value) ? value.variants.detail : "";
}

function parseOrganizationAddress(value: unknown, storeAddressLine1?: string, storeAddressLine2?: string): OrganizationAddressRow | null {
	if (value && typeof value === "object") {
		const row = value as Record<string, unknown>;
		const street = asString(row.street).trim();
		if (street) {
			return {
				street,
				city: optionalTrimmed(row.city),
				region: optionalTrimmed(row.region),
				postalCode: optionalTrimmed(row.postalCode),
				country: optionalTrimmed(row.country),
			};
		}
	}
	const fallbackStreet = [storeAddressLine1, storeAddressLine2]
		.filter((s) => s && s.trim())
		.join(", ")
		.trim();
	if (fallbackStreet) {
		return { street: fallbackStreet };
	}
	return null;
}

function parseSameAs(value: unknown, fallback: string[]): string[] {
	const result = new Set<string>();
	if (Array.isArray(value)) {
		for (const entry of value) {
			if (typeof entry === "string" && entry.trim().length > 0) {
				result.add(entry.trim());
			}
		}
	}
	for (const url of fallback) {
		if (url && url.trim().length > 0) {
			result.add(url.trim());
		}
	}
	return Array.from(result);
}

/**
 * Both reads are cross-request cached (1h, `settings` tag) — no Mongo on the
 * root-layout hot path. Throws only if the settings docs are unavailable.
 */
async function loadSiteJsonLdPayload() {
	const [store, docs] = await Promise.all([getStoreSettingsCached(), getStorefrontSettingDocsCached()]);

	const map = new Map(docs.map((doc) => [doc.key, doc.value]));
	const siteUrl = resolvePublicSiteUrl(store.publicSiteUrl);
	const socialFallback = [store.socialFacebook, store.socialInstagram, store.socialTiktok, store.socialYoutube, store.socialGoogleMaps].filter(
		(url) => typeof url === "string" && url.trim().length > 0,
	);

	const logoUrl =
		store.brandLogoLight.trim() || store.brandLogoDark.trim() || storedImageDetail(map.get("seo.ogImageDefault")) || storedImageDetail(map.get("store.logo")) || undefined;

	return {
		siteName: asString(map.get("seo.organization.legalName"), store.siteName) || "Ibrahim Mobile Store",
		siteTagline: store.siteTagline || "Preowned Mobiles and Gadgets",
		siteUrl,
		contactPhone: asString(map.get("seo.organization.contactPhone"), store.supportPhone) || store.whatsappNumber,
		contactEmail: asString(map.get("seo.organization.contactEmail"), store.supportEmail),
		logoUrl: logoUrl || undefined,
		sameAs: parseSameAs(map.get("seo.organization.sameAs"), socialFallback),
		// Omitted when unset — no invented hours in structured data.
		openingHours: store.storeHours?.trim() || undefined,
		address: parseOrganizationAddress(map.get("seo.organization.address"), store.storeAddressLine1, store.storeAddressLine2) ?? undefined,
	};
}

async function loadSiteJsonLdScripts(): Promise<{ organization: string; website: string } | null> {
	try {
		const payload = await loadSiteJsonLdPayload();
		return {
			organization: jsonLdScriptContent(organizationJsonLd(payload)),
			website: jsonLdScriptContent(websiteJsonLd(payload)),
		};
	} catch {
		// Build / cold Mongo must not fail prerender (e.g. `/_not-found` during
		// `next build` when MONGODB_URI is unset on the build machine).
		return null;
	}
}

/** Global Organization + WebSite JSON-LD on every storefront page. */
export async function SiteJsonLd() {
	const scripts = await loadSiteJsonLdScripts();
	if (!scripts) {
		return null;
	}

	return (
		<>
			<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scripts.organization }} />
			<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scripts.website }} />
		</>
	);
}
