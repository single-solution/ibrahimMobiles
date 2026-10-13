/**
 * Direct access to the E2E database from specs (assertions on stock, orders,
 * loyalty, and reading captured OTP codes). Uses the plain `mongodb` driver so
 * Playwright workers never load the app's Mongoose models.
 */

import { MongoClient, type Db, type Document } from "mongodb";

import { assertLoopbackMongoUri, MONGODB_URI } from "./env";

let clientPromise: Promise<MongoClient> | null = null;

export async function getDb(): Promise<Db> {
	assertLoopbackMongoUri(MONGODB_URI);
	clientPromise ??= MongoClient.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5_000 });
	return (await clientPromise).db();
}

export async function closeDb(): Promise<void> {
	if (clientPromise) {
		const client = await clientPromise;
		clientPromise = null;
		await client.close();
	}
}

/** Last 10 digits — same fingerprint the app keys OTP rows and captures on. */
export function phoneFingerprint(phone: string): string {
	return phone.replace(/\D/g, "").slice(-10);
}

/** Canonical E.164 form the storefront stores on `Customer.phoneNumber`. */
export function canonicalPhone(phone: string): string {
	return `+92${phoneFingerprint(phone)}`;
}

/** Drop OTP rows + captures for a phone so a (re)try never hits the 60s resend cooldown. */
export async function resetOtpState(phone: string): Promise<void> {
	const db = await getDb();
	const fingerprint = phoneFingerprint(phone);
	await Promise.all([db.collection("otpcodes").deleteMany({ phoneFingerprint: fingerprint }), db.collection("e2e_otp_captures").deleteMany({ phoneFingerprint: fingerprint })]);
}

/** Code captured by the `e2e-capture` OTP provider, or null until it arrives. */
export async function capturedOtpCode(phone: string): Promise<string | null> {
	const db = await getDb();
	const row = await db.collection<{ code: string }>("e2e_otp_captures").findOne({ phoneFingerprint: phoneFingerprint(phone) });
	return row?.code ?? null;
}

export interface VariantStock {
	variantId: string;
	quantity: number;
}

/** Stock of the variant at `index` of a product (seed order). */
export async function variantStock(productSlug: string, index = 0): Promise<VariantStock> {
	const db = await getDb();
	const product = await db.collection("products").findOne({ slug: productSlug }, { projection: { variants: 1 } });
	const variant = product?.variants?.[index];
	if (!variant) {
		throw new Error(`No variant ${index} for product ${productSlug}`);
	}
	return { variantId: String(variant._id), quantity: variant.quantity };
}

export async function findOrder(orderNumber: string): Promise<Document | null> {
	const db = await getDb();
	return db.collection("orders").findOne({ orderNumber });
}

export async function findCustomer(phone: string): Promise<Document | null> {
	const db = await getDb();
	return db.collection("customers").findOne({ phoneNumber: canonicalPhone(phone) });
}

export async function loyaltyBalance(phone: string): Promise<number> {
	const db = await getDb();
	const customer = await findCustomer(phone);
	if (!customer) return 0;
	const account = await db.collection("loyaltyaccounts").findOne({ customerId: customer._id });
	return account?.balance ?? 0;
}
