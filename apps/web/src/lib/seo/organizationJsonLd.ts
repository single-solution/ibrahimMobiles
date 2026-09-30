/** Organization / LocalBusiness + WebSite JSON-LD (site-wide, home). */

import type { SeoSettings } from "./jsonLdShared";

/* --------------------------------------------------------------------------
 * Organization + WebSite JSON-LD (home)
 * ------------------------------------------------------------------------ */

export function organizationJsonLd(
	settings: SeoSettings & {
		contactPhone?: string;
		contactEmail?: string;
		logoUrl?: string;
		sameAs?: string[];
		openingHours?: string;
		priceRange?: string;
		currenciesAccepted?: string;
		paymentAccepted?: string;
		address?: {
			street?: string;
			city?: string;
			region?: string;
			postalCode?: string;
			country?: string;
		};
	},
): Record<string, unknown> {
	const jsonLd: Record<string, unknown> = {
		"@context": "https://schema.org",
		"@type": ["Store", "ElectronicsStore", "LocalBusiness", "Organization"],
		name: settings.siteName,
		url: settings.siteUrl,
		description: settings.siteTagline,
		currenciesAccepted: settings.currenciesAccepted || "PKR",
		paymentAccepted: settings.paymentAccepted || "Cash on Delivery, Bank Transfer, Card",
		priceRange: settings.priceRange || "PKR 5,000 - 500,000",
		areaServed: {
			"@type": "Country",
			name: "Pakistan",
		},
	};
	if (settings.logoUrl) {
		jsonLd.logo = settings.logoUrl;
		jsonLd.image = settings.logoUrl;
	}
	if (settings.sameAs && settings.sameAs.length > 0) {
		jsonLd.sameAs = settings.sameAs;
	}
	if (settings.address?.street?.trim()) {
		// Only publish what is configured — no invented city/postcode.
		jsonLd.address = {
			"@type": "PostalAddress",
			streetAddress: settings.address.street,
			addressLocality: settings.address.city?.trim() || undefined,
			addressRegion: settings.address.region?.trim() || undefined,
			postalCode: settings.address.postalCode?.trim() || undefined,
			addressCountry: settings.address.country?.trim() || "PK",
		};
	}
	if (settings.contactPhone || settings.contactEmail) {
		jsonLd.telephone = settings.contactPhone;
		jsonLd.email = settings.contactEmail;
		jsonLd.contactPoint = [
			{
				"@type": "ContactPoint",
				contactType: "customer service",
				telephone: settings.contactPhone,
				email: settings.contactEmail,
				areaServed: "PK",
				availableLanguage: ["en", "ur"],
			},
		];
	}
	const openingHoursSpecification = parseOpeningHours(settings.openingHours);
	if (openingHoursSpecification) {
		jsonLd.openingHoursSpecification = openingHoursSpecification;
	}
	return jsonLd;
}

const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const DAY_ALIASES: Record<string, number> = {
	mo: 0,
	mon: 0,
	monday: 0,
	tu: 1,
	tue: 1,
	tues: 1,
	tuesday: 1,
	we: 2,
	wed: 2,
	wednesday: 2,
	th: 3,
	thu: 3,
	thur: 3,
	thurs: 3,
	thursday: 3,
	fr: 4,
	fri: 4,
	friday: 4,
	sa: 5,
	sat: 5,
	saturday: 5,
	su: 6,
	sun: 6,
	sunday: 6,
};

/** "11", "11:30", "11 AM", "9pm" → "HH:MM" (24h), or null. */
function parseClock(raw: string): string | null {
	const match = /^(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?$/i.exec(raw.trim());
	if (!match) {
		return null;
	}
	let hours = Number(match[1]);
	const minutes = Number(match[2] ?? "0");
	const meridiem = match[3]?.toLowerCase().replace(/\./g, "");
	if (meridiem) {
		if (hours < 1 || hours > 12) return null;
		if (meridiem === "pm" && hours !== 12) hours += 12;
		if (meridiem === "am" && hours === 12) hours = 0;
	}
	if (hours > 24 || minutes > 59) {
		return null;
	}
	return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Parse free-text store hours into `openingHoursSpecification`. Accepts
 * e.g. "Mo-Sa 11:00-22:00", "Mon–Sat · 11 AM – 9 PM", "Mon-Fri 10am-8pm,
 * Sat 11am-6pm". Returns `null` (emit nothing) for anything it can't read
 * unambiguously — better no hours than wrong hours.
 */
export function parseOpeningHours(text: string | undefined): Array<Record<string, unknown>> | null {
	if (!text?.trim()) {
		return null;
	}
	const specs: Array<Record<string, unknown>> = [];
	for (const segment of text.split(/[,;\n]+/)) {
		const cleaned = segment.replace(/[·|]/g, " ").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
		if (!cleaned) {
			continue;
		}
		const match = /^([a-z]+)(?:\s*-\s*([a-z]+))?\s*:?\s+(.+?)\s*-\s*(.+)$/i.exec(cleaned);
		if (!match) {
			return null;
		}
		const startDay = DAY_ALIASES[match[1].toLowerCase()];
		const endDay = match[2] ? DAY_ALIASES[match[2].toLowerCase()] : startDay;
		const opens = parseClock(match[3]);
		const closes = parseClock(match[4]);
		if (startDay === undefined || endDay === undefined || !opens || !closes) {
			return null;
		}
		const days: string[] = [];
		for (let offset = 0; offset < 7; offset += 1) {
			const day = (startDay + offset) % 7;
			days.push(DAY_ORDER[day]);
			if (day === endDay) break;
		}
		specs.push({ "@type": "OpeningHoursSpecification", dayOfWeek: days, opens, closes });
	}
	return specs.length > 0 ? specs : null;
}

export function websiteJsonLd(settings: SeoSettings): Record<string, unknown> {
	return {
		"@context": "https://schema.org",
		"@type": "WebSite",
		name: settings.siteName,
		url: settings.siteUrl,
		potentialAction: {
			"@type": "SearchAction",
			target: `${settings.siteUrl}/?q={search_term_string}`,
			"query-input": "required name=search_term_string",
		},
	};
}
