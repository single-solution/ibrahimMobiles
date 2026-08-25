import { getStoreSettingsCached, getCategoriesCached, getGradesCached } from "@/lib/core/cached";
import { getStorefrontBaseUrl } from "@/lib/core/baseUrl";

export const revalidate = 3600;

export async function GET() {
	const [store, categories, grades, baseUrl] = await Promise.all([
		getStoreSettingsCached(),
		getCategoriesCached().catch(() => []),
		getGradesCached().catch(() => []),
		getStorefrontBaseUrl(),
	]);

	const siteName = store.siteName?.trim() || "Ibrahim Mobile Store";
	const siteTagline = store.siteTagline?.trim() || "Preowned Mobiles and Gadgets in Pakistan";
	const supportPhone = store.supportPhone?.trim() || "+92 311 4512735";
	const whatsapp = store.whatsappNumber?.trim() || supportPhone;
	const supportEmail = store.supportEmail?.trim() || "info@ibrahim-mobiles.com";
	const storeAddress =
		store.storeAddressLine1?.trim() ||
		"Shop no LG 42 Lower Ground, Hall Road, Garhi Shahu, Lahore, 54000, Pakistan";
	const hours = store.storeHours?.trim() || "Mon-Sat • 11:00 AM - 10:00 PM (PKT)";

	const activeCategories = categories.filter((c) => c.isActive);

	const markdown = `# ${siteName}
> ${siteTagline}

${siteName} is a trusted retail and online store based on Hall Road, Lahore, Pakistan, specializing in inspected pre-owned, refurbished, and brand-new smartphones, mobile accessories, and electronic gadgets. All devices undergo multi-point technical testing and come with warranty coverage.

## Store Location & Contact Information
- **Physical Address**: ${storeAddress}
- **Operating Hours**: ${hours}
- **Support & Orders Phone**: ${supportPhone}
- **WhatsApp Support**: ${whatsapp}
- **Email**: ${supportEmail}
- **Website URL**: ${baseUrl}

## Purchasing & Delivery Policies
- **Coverage**: Nationwide delivery across Pakistan (Lahore, Karachi, Islamabad, Rawalpindi, Faisalabad, Multan, Peshawar, Quetta, and all major cities).
- **Delivery Time**: 3 to 5 working days.
- **Payment Methods**: Cash on Delivery (COD), Online Card Payments, and Bank Transfer with instant discounts.
- **Warranty & Inspection**: Hardware warranty and battery health checks on graded devices.

## Device Condition Grades
${grades
	.map(
		(g) =>
			`- **${g.label}**: ${g.notes || "Thoroughly tested and certified for hardware, network, and battery health."}`,
	)
	.join("\n")}

## Primary Catalog Categories
${activeCategories
	.map(
		(c) =>
			`- [${c.label}](${baseUrl}/${c.slug}): ${c.description || `Browse quality ${c.label.toLowerCase()} available at ${siteName}.`}`,
	)
	.join("\n")}
- [Deals & Special Offers](${baseUrl}/deals): Limited-time bundle deals and bank transfer discounts.

## Full LLM & Agent Catalog Index
For a complete list of current active products, pricing in PKR, and specifications, see:
- [Full Product Catalog (LLMs Full Index)](${baseUrl}/llms-full.txt)
`;

	return new Response(markdown, {
		status: 200,
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
		},
	});
}
