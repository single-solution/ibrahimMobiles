/**
 * Customer-scoped direct uploads (browser → object storage).
 *
 * Signed-in customers never stream files through the app: the storefront
 * signs a short-lived PUT whose content type AND exact content length are part
 * of the signature, under a key prefix that embeds the customer id
 * (`<purpose>/<customerId>/<date>/<random>.<ext>`). Files are then referenced
 * by their public URL, and every URL a customer submits later is checked with
 * `isCustomerUploadUrl` so one customer can't attach another's (or arbitrary)
 * URLs.
 *
 * Callers (route handlers) own auth + rate limiting; this module only signs
 * and verifies.
 */

import { randomUUID } from "node:crypto";

import { logger } from "@store/shared";
import { resolveStorageProvider } from "@store/shared/server";

export interface CustomerUploadRule {
	/** Key prefix segment, e.g. `return-requests`. */
	purpose: string;
	allowedContentTypes: readonly string[];
	maxBytes: number;
}

export type CustomerPresignResult =
	| { ok: true; uploadUrl: string; publicUrl: string; headers: Record<string, string> }
	| { ok: false; status: 400 | 413 | 415 | 503; error: string };

const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
	"application/pdf": "pdf",
};

const PROBE_SEGMENT = "__probe__";

function customerPrefix(rule: CustomerUploadRule, customerId: string): string {
	return `${rule.purpose}/${customerId.replace(/[^a-f0-9]/gi, "")}/`;
}

export async function presignCustomerUpload(input: { rule: CustomerUploadRule; customerId: string; contentType: unknown; sizeBytes: unknown }): Promise<CustomerPresignResult> {
	const { rule } = input;
	const contentType = typeof input.contentType === "string" ? input.contentType.trim().toLowerCase() : "";
	if (!rule.allowedContentTypes.includes(contentType)) {
		return { ok: false, status: 415, error: `Unsupported file type. Allowed: ${rule.allowedContentTypes.join(", ")}.` };
	}
	const sizeBytes = typeof input.sizeBytes === "number" ? input.sizeBytes : Number(input.sizeBytes);
	if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) {
		return { ok: false, status: 400, error: "File size is required." };
	}
	if (sizeBytes > rule.maxBytes) {
		return { ok: false, status: 413, error: `File is too large (max ${Math.round(rule.maxBytes / (1024 * 1024))} MB).` };
	}

	const unavailable = { ok: false, status: 503, error: "Uploads are not available right now. Please send the files on WhatsApp instead." } as const;
	try {
		const storage = await resolveStorageProvider();
		if (!storage.createPresignedUploadUrl) {
			return unavailable;
		}
		const date = new Date().toISOString().slice(0, 10);
		const extension = EXTENSION_BY_CONTENT_TYPE[contentType] ?? "bin";
		const key = `${customerPrefix(rule, input.customerId)}${date}/${randomUUID()}.${extension}`;
		const { uploadUrl, publicUrl } = await storage.createPresignedUploadUrl(key, contentType, { contentLength: sizeBytes });
		return { ok: true, uploadUrl, publicUrl, headers: { "Content-Type": contentType } };
	} catch (error) {
		logger.warn({ error, purpose: rule.purpose }, "Customer upload presign failed");
		return unavailable;
	}
}

/**
 * True when `url` is a public URL this customer could have obtained from
 * `presignCustomerUpload` for `rule` — same storage origin + path prefix.
 */
export async function isCustomerUploadUrl(url: unknown, rule: CustomerUploadRule, customerId: string): Promise<boolean> {
	if (typeof url !== "string" || url.length > 1000) {
		return false;
	}
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
			return false;
		}
	} catch {
		return false;
	}
	try {
		const storage = await resolveStorageProvider();
		if (!storage.createPresignedUploadUrl) {
			return false;
		}
		// Signing is local (no network) — derive the exact public base for this
		// customer's prefix from the provider instead of guessing hosts.
		const probeKey = `${customerPrefix(rule, customerId)}${PROBE_SEGMENT}`;
		const { publicUrl } = await storage.createPresignedUploadUrl(probeKey, rule.allowedContentTypes[0] ?? "application/octet-stream");
		const base = publicUrl.slice(0, publicUrl.length - PROBE_SEGMENT.length);
		return url.startsWith(base) && !url.slice(base.length).includes("..");
	} catch {
		return false;
	}
}
