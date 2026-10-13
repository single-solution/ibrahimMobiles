/**
 * Deterministic E2E seed.
 *
 * Exports plain data (products, phones, admin credentials) that specs import,
 * plus `seedDatabase()`, which the stack script runs once against the
 * in-memory replica set. `@store/db` / `@store/shared` are imported lazily
 * inside `seedDatabase()` so specs importing the constants never load
 * Mongoose into the Playwright worker.
 *
 * The admin passwords below are TEST-ONLY and live nowhere else: they only
 * open the throwaway database on a loopback port.
 */

import { createHash } from "node:crypto";

import { WEB_URL } from "./support/env";

export const ADMIN_USERS = {
	owner: { email: "owner@e2e.test", password: "E2e-Owner-Passw0rd!", name: "E2E Owner", role: "owner" as const },
	support: { email: "support@e2e.test", password: "E2e-Support-Passw0rd!", name: "E2E Support", role: "support_staff" as const },
};

export const STORE = {
	siteName: "E2E Mobile Store",
	bankName: "E2E Test Bank",
	bankAccountTitle: "E2E Mobile Store",
	bankAccountNumber: "0123456789012",
	bankIban: "PK00TEST0000000123456789",
	/** Fake Meta pixel — the consent spec asserts it never loads after "Reject all". */
	metaPixelId: "123456789012345",
	codSurchargePercent: 1,
	courierFlatFeeRupees: 1_500,
	freeDeliveryThresholdRupees: 50_000,
	loyaltyEarnPercent: 1,
} as const;

export const CATEGORIES = {
	phones: { slug: "phones", label: "Phones" },
	accessories: { slug: "accessories", label: "Accessories" },
} as const;

export const BRANDS = {
	apple: { slug: "apple", name: "Apple", categorySlugs: ["phones"] },
	samsung: { slug: "samsung", name: "Samsung", categorySlugs: ["phones"] },
	google: { slug: "google", name: "Google", categorySlugs: ["phones"] },
	anker: { slug: "anker", name: "Anker", categorySlugs: ["accessories"] },
} as const;

export const GRADES = {
	brandNew: { categorySlug: "phones", slug: "brand-new", label: "Brand new" },
	likeNew: { categorySlug: "phones", slug: "like-new", label: "Like new" },
	accessoryNew: { categorySlug: "accessories", slug: "new", label: "New" },
} as const;

interface SeedVariant {
	gradeSlug: string;
	priceRupees: number;
	quantity: number;
	storage?: "128gb" | "256gb";
}

interface SeedProduct {
	slug: string;
	name: string;
	brandSlug: string;
	categorySlug: string;
	isFeatured?: boolean;
	variants: SeedVariant[];
}

/**
 * One product per mutating flow so parallel specs never race on the same
 * variant's stock. `iphone-15-pro` is read-only (smoke / PDP specs).
 */
export const PRODUCTS = {
	/** PDP smoke: three variants across two grades and two storage options. */
	iphone15Pro: {
		slug: "iphone-15-pro",
		name: "iPhone 15 Pro",
		brandSlug: "apple",
		categorySlug: "phones",
		isFeatured: true,
		variants: [
			{ gradeSlug: "brand-new", storage: "128gb", priceRupees: 300_000, quantity: 5 },
			{ gradeSlug: "brand-new", storage: "256gb", priceRupees: 340_000, quantity: 5 },
			{ gradeSlug: "like-new", storage: "128gb", priceRupees: 250_000, quantity: 5 },
		],
	},
	/** Sold out everywhere — listing/PDP must say so and block add-to-cart. */
	iphone12Mini: {
		slug: "iphone-12-mini",
		name: "iPhone 12 Mini",
		brandSlug: "apple",
		categorySlug: "phones",
		variants: [{ gradeSlug: "like-new", storage: "128gb", priceRupees: 90_000, quantity: 0 }],
	},
	/** Checkout (COD) flow. */
	galaxyS24: {
		slug: "galaxy-s24",
		name: "Galaxy S24",
		brandSlug: "samsung",
		categorySlug: "phones",
		variants: [{ gradeSlug: "brand-new", storage: "256gb", priceRupees: 200_000, quantity: 20 }],
	},
	/** Customer-cancel flow. */
	galaxyA55: {
		slug: "galaxy-a55",
		name: "Galaxy A55",
		brandSlug: "samsung",
		categorySlug: "phones",
		variants: [{ gradeSlug: "brand-new", storage: "128gb", priceRupees: 95_000, quantity: 20 }],
	},
	/** Bank-transfer flow. */
	iphone13: {
		slug: "iphone-13",
		name: "iPhone 13",
		brandSlug: "apple",
		categorySlug: "phones",
		variants: [{ gradeSlug: "like-new", storage: "128gb", priceRupees: 150_000, quantity: 20 }],
	},
	/** Admin fulfilment path (IMEI required — phones category). */
	pixel8: {
		slug: "pixel-8",
		name: "Pixel 8",
		brandSlug: "google",
		categorySlug: "phones",
		variants: [{ gradeSlug: "brand-new", storage: "128gb", priceRupees: 180_000, quantity: 20 }],
	},
	/** Offer parity: accessory under the 10%-off accessories offer, below the free-delivery threshold. */
	ankerPowerCore: {
		slug: "anker-powercore-20k",
		name: "PowerCore 20K",
		brandSlug: "anker",
		categorySlug: "accessories",
		variants: [{ gradeSlug: "new", priceRupees: 12_345, quantity: 50 }],
	},
	/** Review flow: delivered order → review → moderation → PDP. */
	ankerCable: {
		slug: "anker-usb-c-cable",
		name: "USB-C Cable 2m",
		brandSlug: "anker",
		categorySlug: "accessories",
		variants: [{ gradeSlug: "new", priceRupees: 2_500, quantity: 50 }],
	},
} satisfies Record<string, SeedProduct>;

export const OFFER = {
	slug: "accessories-10-off",
	title: "10% off accessories",
	percent: 10,
} as const;

/**
 * Distinct customer phones per flow (OTP cooldowns, the 3-open-orders cap and
 * rate limits are all per phone). Valid PK mobiles: `03` + 9 digits.
 */
export const PHONES = {
	checkoutCod: "03210000101",
	cancel: "03210000102",
	bankTransfer: "03210000103",
	statusPath: "03210000104",
	offerParity: "03210000105",
	wishlist: "03210000106",
	review: "03210000107",
} as const;

/** 15-digit IMEI with a valid Luhn check digit (the admin rejects bad ones). */
export const VALID_IMEI = "490154203237518";

/**
 * Stable ObjectId: `createdAt` seconds (so id timestamps stay sensible) +
 * 8 bytes of a hash of `key`. Re-seeding yields the same product / variant
 * ids, so a reused production build (`E2E_SKIP_BUILD=1`) whose prerendered
 * pages embed them still matches the database.
 */
function stableObjectId(key: string, createdAt: Date): string {
	const seconds = Math.floor(createdAt.getTime() / 1000)
		.toString(16)
		.padStart(8, "0");
	return seconds + createHash("sha1").update(`e2e:${key}`).digest("hex").slice(0, 16);
}

function placeholderImage(label: string, hue: number) {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800"><rect width="800" height="800" fill="hsl(${hue},55%,82%)"/><text x="400" y="420" font-family="sans-serif" font-size="48" text-anchor="middle" fill="#1f2937">${label}</text></svg>`;
	const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
	return {
		variants: { thumb: url, card: url, detail: url, full: url },
		blurDataURL: url,
		width: 800,
		height: 800,
		alt: label,
	};
}

/** Wipe and seed the E2E database. Idempotent; used by `e2e/support/stack.ts`. */
export async function seedDatabase(): Promise<void> {
	const db = await import("@store/db");
	const shared = await import("@store/shared");
	const { Attribute, Brand, Category, Grade, Offer, Product, Setting, User, connectDB } = db;
	const mongoose = (await import("mongoose")).default;

	await connectDB();
	await mongoose.connection.db!.dropDatabase();
	// Collections + indexes up front (unique idempotency / order-number keys, TTLs).
	await Promise.all(Object.values(mongoose.models).map((model) => model.createCollection().then(() => model.syncIndexes())));

	const settings: Record<string, unknown> = {
		siteName: STORE.siteName,
		publicSiteUrl: WEB_URL,
		supportPhone: "0300 0000000",
		supportEmail: "support@e2e.test",
		storeAddressLine1: "1 Test Street, Lahore",
		storeHours: "10am – 8pm",
		paymentBankTransferEnabled: true,
		paymentCodEnabled: true,
		codSurchargePercent: STORE.codSurchargePercent,
		bankName: STORE.bankName,
		bankAccountTitle: STORE.bankAccountTitle,
		bankAccountNumber: STORE.bankAccountNumber,
		bankIban: STORE.bankIban,
		courierFlatFeeRupees: STORE.courierFlatFeeRupees,
		freeDeliveryThresholdRupees: STORE.freeDeliveryThresholdRupees,
		loyaltyEarnPercent: STORE.loyaltyEarnPercent,
		metaPixelId: STORE.metaPixelId,
		consentBannerEnabled: true,
		customerWhatsAppNotificationsEnabled: false,
	};
	await Setting.insertMany(
		Object.entries(settings).map(([field, value]) => ({
			key: shared.toStoreSettingKey(field as keyof typeof shared.STORE_SETTING_DEFAULTS),
			value,
			group: shared.groupForField(field as keyof typeof shared.STORE_SETTING_DEFAULTS),
		})),
	);

	await Category.insertMany([
		{ ...CATEGORIES.phones, description: "Graded smartphones, IMEI-checked.", icon: "Smartphone", sortOrder: 0, isActive: true, requiresSerial: true },
		{ ...CATEGORIES.accessories, description: "Chargers, cables and power banks.", icon: "Cable", sortOrder: 1, isActive: true, requiresSerial: false },
	]);
	await Brand.insertMany(Object.values(BRANDS).map((brand) => ({ ...brand, categorySlugs: [...brand.categorySlugs], isActive: true })));
	await Grade.insertMany(
		Object.values(GRADES).map((grade, index) => ({
			...grade,
			notes: `${grade.label} — inspected and tested.`,
			color: ["#15803d", "#2563eb", "#0f766e"][index] ?? "#1f2937",
			isActive: true,
		})),
	);
	await Attribute.create({
		categorySlug: "phones",
		slug: "storage",
		label: "Storage",
		unit: "gb",
		options: [
			{ value: "128gb", label: "128" },
			{ value: "256gb", label: "256" },
		],
		cardPosition: "title-chips",
		isActive: true,
	});

	const productDocs = Object.values(PRODUCTS).map((product, index) => {
		const isPhone = product.categorySlug === "phones";
		// Stable, distinct createdAt so "newest" ordering is deterministic.
		const createdAt = new Date(Date.UTC(2026, 0, 1 + index));
		return {
			_id: stableObjectId(`product:${product.slug}`, createdAt),
			slug: product.slug,
			name: product.name,
			brandSlug: product.brandSlug,
			categorySlug: product.categorySlug,
			isActive: true,
			isArchived: false,
			isFeatured: "isFeatured" in product ? product.isFeatured === true : false,
			images: [placeholderImage(product.name, (index * 47) % 360), placeholderImage(`${product.name} back`, (index * 47 + 120) % 360)],
			attributeSlugs: isPhone ? ["storage"] : [],
			variants: (product.variants as readonly SeedVariant[]).map((variant, variantIndex) => ({
				_id: stableObjectId(`variant:${product.slug}:${variantIndex}`, createdAt),
				gradeSlug: variant.gradeSlug,
				priceRupees: variant.priceRupees,
				quantity: variant.quantity,
				forceOutOfStock: false,
				warrantyDays: 180,
				attributes: variant.storage ? { storage: variant.storage } : {},
			})),
			createdAt,
		};
	});
	for (const doc of productDocs) {
		// `create` (not insertMany) so the price-summary hooks run per document.
		await Product.create(doc);
	}

	await Offer.create({
		_id: stableObjectId(`offer:${OFFER.slug}`, new Date(Date.UTC(2026, 0, 1))),
		slug: OFFER.slug,
		title: OFFER.title,
		description: "Every accessory is 10% off during the E2E sale.",
		discountLabel: "10% off",
		badgeLabel: "-10%",
		color: "#e1ff51",
		isActive: true,
		sortOrder: 0,
		conditions: [{ type: "categories", operator: "in", value: ["accessories"] }],
		action: { type: "percentage_discount", value: OFFER.percent, target: "matched_items" },
		schedule: {},
		constraints: { allowLoyaltyPoints: false, isStackable: false, usageCount: 0 },
	});

	for (const user of Object.values(ADMIN_USERS)) {
		await User.create({
			email: user.email,
			name: user.name,
			role: user.role,
			passwordHash: await shared.hashPassword(user.password),
			isActive: true,
			isSuperAdmin: user.role === "owner",
		});
	}
}
