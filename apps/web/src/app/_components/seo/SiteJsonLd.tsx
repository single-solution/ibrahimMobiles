import { connectDB, getStoreSettings, Setting } from "@store/db";
import { resolvePublicSiteUrl, type StoredImage } from "@store/shared";

import { organizationJsonLd, websiteJsonLd, jsonLdScriptContent } from "@/lib/seo/jsonLd";

interface OrganizationAddressRow {
	street: string;
	city: string;
	region: string;
	postalCode: string;
	country: string;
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

function parseOrganizationAddress(
	value: unknown,
	storeAddressLine1?: string,
	storeAddressLine2?: string,
): OrganizationAddressRow | null {
	if (value && typeof value === "object") {
		const row = value as Record<string, unknown>;
		const street = asString(row.street).trim();
		if (street) {
			return {
				street,
				city: asString(row.city).trim() || "Lahore",
				region: asString(row.region).trim() || "Punjab",
				postalCode: asString(row.postalCode).trim() || "54000",
				country: asString(row.country, "PK").trim() || "PK",
			};
		}
	}
	const fallbackStreet = [storeAddressLine1, storeAddressLine2].filter((s) => s && s.trim()).join(", ").trim();
	if (fallbackStreet) {
		return {
			street: fallbackStreet,
			city: "Lahore",
			region: "Punjab",
			postalCode: "54000",
			country: "PK",
		};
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

async function loadSiteJsonLdPayload() {
	await connectDB();
	const [store, docs] = await Promise.all([
		getStoreSettings(),
		Setting.find({
			key: {
				$in: [
					"seo.organization.legalName",
					"seo.organization.contactPhone",
					"seo.organization.contactEmail",
					"seo.organization.address",
					"seo.organization.sameAs",
					"seo.ogImageDefault",
					"store.logo",
				],
			},
		})
			.select({ key: 1, value: 1 })
			.lean<Array<{ key: string; value: unknown }>>(),
	]);

	const map = new Map(docs.map((doc) => [doc.key, doc.value]));
	const siteUrl = resolvePublicSiteUrl(store.publicSiteUrl);
	const socialFallback = [
		store.socialFacebook,
		store.socialInstagram,
		store.socialTiktok,
		store.socialYoutube,
		store.socialGoogleMaps,
	].filter((url) => typeof url === "string" && url.trim().length > 0);

	const logoUrl =
		store.brandLogoLight.trim() ||
		store.brandLogoDark.trim() ||
		storedImageDetail(map.get("seo.ogImageDefault")) ||
		storedImageDetail(map.get("store.logo")) ||
		undefined;

	return {
		siteName: asString(map.get("seo.organization.legalName"), store.siteName) || "Ibrahim Mobile Store",
		siteTagline: store.siteTagline || "Preowned Mobiles and Gadgets",
		siteUrl,
		contactPhone: asString(map.get("seo.organization.contactPhone"), store.supportPhone) || store.whatsappNumber,
		contactEmail: asString(map.get("seo.organization.contactEmail"), store.supportEmail),
		logoUrl: logoUrl || undefined,
		sameAs: parseSameAs(map.get("seo.organization.sameAs"), socialFallback),
		openingHours: store.storeHours?.trim() || "Mo-Sa 11:00-22:00",
		address: parseOrganizationAddress(map.get("seo.organization.address"), store.storeAddressLine1, store.storeAddressLine2) ?? undefined,
	};
}

/** Global Organization + WebSite JSON-LD on every storefront page. */
export async function SiteJsonLd() {
	try {
		const payload = await loadSiteJsonLdPayload();
		const organization = organizationJsonLd(payload);
		const website = websiteJsonLd(payload);

		return (
			<>
				<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScriptContent(organization) }} />
				<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScriptContent(website) }} />
			</>
		);
	} catch {
		// Build / cold Mongo must not fail prerender (e.g. `/_not-found` during
		// `next build` when MONGODB_URI is unset on the build machine).
		return null;
	}
}
