/**
 * Admin upload endpoint.
 *
 * - `kind=image` (default): receives the WebP variant ladder + blur that the
 *   admin browser (`imageEncoder.ts`) already produced, validates each, and
 *   streams them to storage. Returns a fully-formed `StoredImage`. Resizing is
 *   client-side so the API only validates and streams to R2.
 * - `kind=video`: stores a small (≤ 4 MB) original video directly. Larger
 *   videos must use `kind=presigned`. Returns `{ url, contentType, sizeBytes }`.
 * - `kind=presigned`: signs direct browser → R2 PUTs so large bodies never
 *   pass through the app (serverless hosts cap bodies, e.g. 4.5 MB on Vercel).
 *   `mediaKind=video` (default) takes `contentType` (mp4/webm) + `sizeBytes`;
 *   `mediaKind=image` takes `size_<variant>`, `blurDataURL`, `width`,
 *   `height` and returns one PUT ticket per variant plus the `StoredImage`.
 *   Content types are allowlisted (no SVG/HTML) and declared sizes capped.
 *
 * Multipart form fields (image):
 *   - `variant_thumb|card|detail|full` — required WebP blobs
 *   - `blurDataURL` — required inline blur placeholder
 *   - `width` / `height` — source dimensions
 *   - `altTextBase` — base alt text
 *   - `subjectKind` / `subjectId` — storage key prefix
 *
 * Content is verified by sniffing each variant's magic bytes before
 * trusting the browser-supplied MIME (`security.md` § File Upload).
 */

import { after } from "next/server";
import { assertContentTypeMatches, badRequest, logger, ok, payloadTooLarge, serverError, SNIFF_BYTE_COUNT, unsupportedMediaType, type StoredImage } from "@store/shared";
import { resolveStorageProvider } from "@store/shared/server";

import { requireSession } from "@/lib/api/requireSession";
import type { VerifiedUser } from "@/lib/permissions";
import { recordActivity } from "@/lib/services/activityLog";
import {
	ALLOWED_IMAGE_MIME,
	ALLOWED_VIDEO_MIME,
	MAX_SERVER_UPLOAD_BYTES,
	MAX_VARIANT_BYTES,
	MAX_VIDEO_BYTES,
	MAX_VIDEO_MB,
	type AllowedImageMime,
	type AllowedVideoMime,
	type ImageVariantName,
} from "@/lib/uploads/limits";
import { assertValidImageMeta, shortId, storeImage, UploadValidationError } from "@/lib/uploads/storeImage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function todayIsoDate(): string {
	return new Date().toISOString().slice(0, 10);
}

const MAX_SEGMENT_LENGTH = 64;
const IMAGE_VARIANT_ORDER: ImageVariantName[] = ["thumb", "card", "detail", "full"];
const IMAGE_EXTENSION_BY_MIME: Record<AllowedImageMime, string> = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
	"image/avif": "avif",
};

function sanitizeSegment(value: string | null | undefined): string | null {
	if (!value) return null;
	const cleaned = value
		.toLowerCase()
		.replace(/[^a-z0-9-_]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, MAX_SEGMENT_LENGTH);
	return cleaned.length > 0 ? cleaned : null;
}

function buildKeyPrefix(subjectKind: string | null, subjectId: string | null): string {
	const segments: string[] = [];
	segments.push(sanitizeSegment(subjectKind) ?? "uploads");
	if (subjectId) {
		const cleanedId = sanitizeSegment(subjectId);
		if (cleanedId) segments.push(cleanedId);
	}
	segments.push(todayIsoDate());
	return segments.join("/");
}

/** Audit trail for uploads (A23) — kind + count + subject, written after the response. */
function auditUpload(actor: VerifiedUser, mediaKind: "image" | "video", count: number, subjectKind: string | null, subjectId: string | null, detail?: string) {
	after(() =>
		recordActivity({
			actor,
			action: "uploaded",
			resourceType: "media",
			resourceId: subjectId ?? undefined,
			resourceLabel: `${count} ${mediaKind}${count === 1 ? "" : "s"}${subjectKind ? ` for ${subjectKind}` : ""}`,
			detail,
		}),
	);
}

export async function POST(request: Request) {
	const { actor, response } = await requireSession("media_upload");
	if (response) return response;
	const userId = actor.id;

	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		return badRequest("Expected multipart/form-data body.");
	}

	const kindRaw = (formData.get("kind") ?? "image").toString().toLowerCase();
	const kind = kindRaw === "video" ? "video" : kindRaw === "presigned" ? "presigned" : "image";

	const subjectKind = formData.get("subjectKind")?.toString() ?? null;
	const subjectId = formData.get("subjectId")?.toString() ?? null;
	const altTextBase = formData.get("altTextBase")?.toString().trim() ?? "";

	try {
		if (kind === "presigned") {
			const storage = await resolveStorageProvider();
			if (!storage.createPresignedUploadUrl) {
				return badRequest("Direct presigned upload not available for current storage provider.");
			}
			const createPresignedUploadUrl = storage.createPresignedUploadUrl.bind(storage);
			const keyPrefix = buildKeyPrefix(subjectKind, subjectId);
			const mediaKind = (formData.get("mediaKind") ?? "video").toString();

			if (mediaKind === "image") {
				// Pre-encoded WebP ladder goes browser → R2 directly; the function
				// only validates the declared sizes/meta and signs one PUT per variant.
				const contentType = formData.get("contentType")?.toString() || "image/webp";
				if (!ALLOWED_IMAGE_MIME.includes(contentType as AllowedImageMime)) {
					return unsupportedMediaType(`Unsupported image type "${contentType}". Allowed: ${ALLOWED_IMAGE_MIME.join(", ")}.`);
				}
				const blurDataURL = formData.get("blurDataURL")?.toString() ?? "";
				const width = Number(formData.get("width"));
				const height = Number(formData.get("height"));
				assertValidImageMeta(blurDataURL, width, height);
				const extension = IMAGE_EXTENSION_BY_MIME[contentType as AllowedImageMime];
				const variants = {} as Record<ImageVariantName, string>;
				const uploads = {} as Record<ImageVariantName, { uploadUrl: string; publicUrl: string }>;
				for (const name of IMAGE_VARIANT_ORDER) {
					const declaredBytes = Number(formData.get(`size_${name}`));
					if (!Number.isInteger(declaredBytes) || declaredBytes < 1) {
						return badRequest(`Missing size for "${name}" image variant.`);
					}
					if (declaredBytes > MAX_VARIANT_BYTES) {
						return payloadTooLarge(`"${name}" variant is too large.`);
					}
					const ticket = await createPresignedUploadUrl(`${keyPrefix}/${name}-${shortId()}.${extension}`, contentType, { contentLength: declaredBytes });
					uploads[name] = ticket;
					variants[name] = ticket.publicUrl;
				}
				const image: StoredImage = { variants, blurDataURL, width: Math.trunc(width), height: Math.trunc(height), alt: altTextBase || "image" };
				logger.info({ userId, subjectKind, subjectId }, "uploads: presigned image urls generated");
				auditUpload(actor, "image", 1, subjectKind, subjectId, "Direct-to-storage upload signed");
				return ok({ uploads, contentType, image });
			}

			const contentType = formData.get("contentType")?.toString() || "video/mp4";
			if (!ALLOWED_VIDEO_MIME.includes(contentType as AllowedVideoMime)) {
				return unsupportedMediaType(`Unsupported video type "${contentType}". Allowed: ${ALLOWED_VIDEO_MIME.join(", ")}.`);
			}
			const declaredBytes = Number(formData.get("sizeBytes"));
			if (!Number.isInteger(declaredBytes) || declaredBytes < 1) {
				return badRequest("Missing video size.");
			}
			if (declaredBytes > MAX_VIDEO_BYTES) {
				return payloadTooLarge(`Video exceeds ${MAX_VIDEO_MB} MB.`);
			}
			const extension = contentType === "video/webm" ? "webm" : "mp4";
			const RADIX_BASE36 = 36;
			const key = `${keyPrefix}/video-${Date.now().toString(RADIX_BASE36)}.${extension}`;
			const presigned = await createPresignedUploadUrl(key, contentType, { contentLength: declaredBytes });
			logger.info({ userId, subjectKind, subjectId, key }, "uploads: presigned url generated");
			auditUpload(actor, "video", 1, subjectKind, subjectId, `Direct-to-storage upload signed (${declaredBytes} bytes)`);
			return ok({ ...presigned, contentType });
		}

		if (kind === "image") {
			const storage = await resolveStorageProvider();
			const keyPrefix = buildKeyPrefix(subjectKind, subjectId);
			const variants = {} as Record<ImageVariantName, Buffer>;
			for (const name of IMAGE_VARIANT_ORDER) {
				const part = formData.get(`variant_${name}`);
				if (!(part instanceof File)) {
					return badRequest(`Missing "${name}" image variant.`);
				}
				variants[name] = Buffer.from(await part.arrayBuffer());
			}
			const stored = await storeImage({
				variants,
				blurDataURL: formData.get("blurDataURL")?.toString() ?? "",
				width: Number(formData.get("width")),
				height: Number(formData.get("height")),
				alt: altTextBase || "image",
				keyPrefix,
				storage,
			});
			logger.info({ userId, subjectKind, subjectId, width: stored.width, height: stored.height }, "uploads: image stored");
			auditUpload(actor, "image", 1, subjectKind, subjectId);
			return ok(stored);
		}

		const file = formData.get("file");
		if (!(file instanceof File)) {
			return badRequest("Missing `file` field in multipart form data.");
		}
		const fileType = file.type;
		const fileSize = file.size;
		if (!ALLOWED_VIDEO_MIME.includes(fileType as AllowedVideoMime)) {
			return unsupportedMediaType(`Unsupported video type "${fileType}". Allowed: ${ALLOWED_VIDEO_MIME.join(", ")}.`);
		}
		// Larger videos must use the presigned direct-to-R2 path — the function
		// body limit would reject them anyway.
		if (fileSize > MAX_SERVER_UPLOAD_BYTES) {
			return payloadTooLarge("Video is too large for a server upload. Retry so it uploads directly to storage.");
		}
		const arrayBuffer = await file.arrayBuffer();
		const buffer = Buffer.from(arrayBuffer);
		const sniffError = assertContentTypeMatches(buffer.subarray(0, SNIFF_BYTE_COUNT), fileType);
		if (sniffError) {
			return unsupportedMediaType(sniffError);
		}
		const storage = await resolveStorageProvider();
		const keyPrefix = buildKeyPrefix(subjectKind, subjectId);
		const extension = fileType === "video/webm" ? "webm" : "mp4";
		const RADIX_BASE36 = 36;
		const key = `${keyPrefix}/video-${Date.now().toString(RADIX_BASE36)}.${extension}`;
		const url = await storage.put(key, buffer, fileType);
		logger.info({ userId, subjectKind, subjectId, sizeBytes: buffer.length }, "uploads: video stored");
		auditUpload(actor, "video", 1, subjectKind, subjectId, `${buffer.length} bytes`);
		return ok({ url, contentType: fileType, sizeBytes: buffer.length });
	} catch (error) {
		if (error instanceof UploadValidationError) {
			return uploadValidationResponse(error);
		}
		logger.error({ error, userId, kind, subjectKind, subjectId }, "uploads: processing failed");
		return serverError("Upload failed. Please try again.");
	}
}

/** Map `UploadValidationError.status` back to the matching shared helper. */
function uploadValidationResponse(error: UploadValidationError) {
	if (error.status === 413) return payloadTooLarge(error.message);
	if (error.status === 415) return unsupportedMediaType(error.message);
	return badRequest(error.message);
}
