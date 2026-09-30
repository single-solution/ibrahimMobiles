import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Tamper-proof "upload ticket" for two-step direct-to-R2 uploads.
 *
 * Step 1 (presign) returns signed PUT URLs plus a ticket that HMAC-binds the
 * resulting public URLs, content type, sizes and the owning resource. Step 2
 * (commit) only accepts URLs carried by a valid, unexpired ticket — so a
 * caller can't attach arbitrary third-party URLs or another thread's objects.
 */

/** Tickets outlive the 15-minute presigned PUT window a little. */
const TICKET_TTL_MS = 20 * 60 * 1000;

function ticketSecret(): string {
	const secret = process.env.AUTH_SECRET?.trim();
	if (!secret) {
		throw new Error("AUTH_SECRET is required to sign upload tickets.");
	}
	return secret;
}

function sign(encodedPayload: string): string {
	return createHmac("sha256", ticketSecret()).update(`upload-ticket:${encodedPayload}`).digest("base64url");
}

export function createUploadTicket<T extends object>(payload: T): string {
	const encoded = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + TICKET_TTL_MS }), "utf8").toString("base64url");
	return `${encoded}.${sign(encoded)}`;
}

/** Returns the payload when the ticket is authentic and unexpired, else `null`. */
export function verifyUploadTicket<T extends object>(ticket: unknown): T | null {
	if (typeof ticket !== "string") {
		return null;
	}
	const [encoded, signature] = ticket.split(".");
	if (!encoded || !signature) {
		return null;
	}
	const expected = Buffer.from(sign(encoded));
	const actual = Buffer.from(signature);
	if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
		return null;
	}
	try {
		const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T & { exp?: number };
		if (typeof payload.exp !== "number" || payload.exp < Date.now()) {
			return null;
		}
		return payload;
	} catch {
		return null;
	}
}

const SNIFF_RANGE_BYTES = 32;
const SNIFF_TIMEOUT_MS = 5_000;

/**
 * Read the first bytes of an uploaded object from its public URL so the
 * commit step can verify magic bytes. Returns `null` when the object can't
 * be read (e.g. public host not reachable from the server) — the caller
 * decides whether that's fatal.
 */
export async function readUploadedObjectHead(publicUrl: string): Promise<Buffer | null> {
	try {
		const response = await fetch(publicUrl, {
			headers: { Range: `bytes=0-${SNIFF_RANGE_BYTES - 1}` },
			cache: "no-store",
			signal: AbortSignal.timeout(SNIFF_TIMEOUT_MS),
		});
		if (!response.ok) {
			return null;
		}
		return Buffer.from(await response.arrayBuffer()).subarray(0, SNIFF_RANGE_BYTES);
	} catch {
		return null;
	}
}
