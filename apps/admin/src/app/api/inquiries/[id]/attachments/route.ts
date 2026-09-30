/**
 * POST /api/inquiries/[id]/attachments
 *
 * Admin attaches an image or file to a chat reply. Behaves like the
 * regular reply endpoint (auto-claim, status flip, counters) but the
 * message also carries one attachment. Gated by `inquiry_reply` (the
 * same permission that controls regular message replies; `inquiry_manage`
 * expands to include `inquiry_reply` so managers also pass).
 *
 * Uploads go browser → R2 directly so large bodies never hit the function's
 * 4.5 MB request limit:
 *
 *   1. JSON `{ action: "presign", kind: "image", sizes, blurDataURL, width, height }`
 *      or `{ action: "presign", kind: "file", filename, mime, sizeBytes }` →
 *      signed PUT URL(s) (content type + length are signed) and a `ticket`.
 *   2. The browser PUTs the bytes.
 *   3. JSON `{ action: "commit", ticket, body }` → verifies the ticket (HMAC,
 *      same inquiry + actor, unexpired), sniffs the uploaded bytes, and posts
 *      the message.
 *
 * A multipart body (pre-encoded WebP variant ladder or a raw `file`) is still
 * accepted as a small (≤ 4 MB) fallback when direct upload is unavailable.
 * All content is sniffed against magic bytes before it is trusted.
 */

import { Inquiry, connectDB } from "@store/db";
import {
	assertContentTypeMatches,
	badRequest,
	created,
	forbidden,
	inquiryStatusPatchAfterMessage,
	isValidId,
	logger,
	notFound,
	parseBody,
	payloadTooLarge,
	serverError,
	SNIFF_BYTE_COUNT,
	unsupportedMediaType,
	type StoredImage,
} from "@store/shared";
import { resolveStorageProvider } from "@store/shared/server";

import { requireSession } from "@/lib/api/requireSession";
import type { VerifiedUser } from "@/lib/permissions";
import { recordActivity } from "@/lib/services/activityLog";
import { toInquiryLatestPage, type InquiryLean } from "@/lib/serializers/inquiry";
import {
	chatAttachmentKeyPrefix,
	chatFileKey,
	fileSignatureMatches,
	isAllowedChatFileMime,
	MAX_CHAT_FILE_BYTES,
	MAX_CHAT_FILE_MB,
	MAX_STORED_FILENAME,
} from "@/lib/uploads/chatAttachments";
import { MAX_SERVER_UPLOAD_BYTES, MAX_VARIANT_BYTES, type ImageVariantName } from "@/lib/uploads/limits";
import { assertValidImageMeta, shortId, storeImage, UploadValidationError } from "@/lib/uploads/storeImage";
import { createUploadTicket, readUploadedObjectHead, verifyUploadTicket } from "@/lib/uploads/uploadTicket";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VARIANT_ORDER: ImageVariantName[] = ["thumb", "card", "detail", "full"];
const MSG_PREVIEW_MAX_LENGTH = 280;

interface RouteContext {
	params: Promise<{ id: string }>;
}

type ImageAttachment = { kind: "image"; image: StoredImage };
type FileAttachment = { kind: "file"; url: string; mime: string; sizeBytes: number; filename: string };
type ChatAttachment = ImageAttachment | FileAttachment;

/** What a presign ticket vouches for; the commit step trusts only this. */
interface AttachmentTicketPayload {
	inquiryId: string;
	actorId: string;
	attachment: ChatAttachment;
}

interface JsonAttachmentBody {
	action?: unknown;
	kind?: unknown;
	sizes?: unknown;
	blurDataURL?: unknown;
	width?: unknown;
	height?: unknown;
	filename?: unknown;
	mime?: unknown;
	sizeBytes?: unknown;
	ticket?: unknown;
	body?: unknown;
}

export async function POST(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("inquiry_reply");
	if (response) return response;

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	await connectDB();
	const existing = await Inquiry.findById(id).lean<InquiryLean>();
	if (!existing) {
		return notFound("Inquiry not found");
	}

	try {
		const isJson = (request.headers.get("content-type") ?? "").includes("application/json");
		if (isJson) {
			const json = await parseBody<JsonAttachmentBody>(request);
			if (json instanceof Response) return json;
			if (json.action === "presign") return await presignAttachment(json, existing, actor);
			if (json.action === "commit") return await commitAttachment(json, existing, actor);
			return badRequest('action must be "presign" or "commit".');
		}
		return await uploadMultipartAttachment(request, existing, actor);
	} catch (error) {
		if (error instanceof UploadValidationError) {
			if (error.status === 413) return payloadTooLarge(error.message);
			if (error.status === 415) return unsupportedMediaType(error.message);
			return badRequest(error.message);
		}
		logger.error({ error, inquiryId: id }, "Failed to attach admin upload");
		return serverError("Upload failed. Please try again.");
	}
}

async function presignAttachment(json: JsonAttachmentBody, existing: InquiryLean, actor: VerifiedUser) {
	const storage = await resolveStorageProvider();
	if (!storage.createPresignedUploadUrl) {
		return badRequest("Direct presigned upload not available for current storage provider.");
	}
	const presign = storage.createPresignedUploadUrl.bind(storage);
	const inquiryId = existing._id.toString();
	const keyPrefix = chatAttachmentKeyPrefix(inquiryId);

	if (json.kind === "image") {
		const blurDataURL = typeof json.blurDataURL === "string" ? json.blurDataURL : "";
		const width = Number(json.width);
		const height = Number(json.height);
		assertValidImageMeta(blurDataURL, width, height);
		const sizes = (json.sizes && typeof json.sizes === "object" ? json.sizes : {}) as Record<string, unknown>;
		const uploads = {} as Record<ImageVariantName, { uploadUrl: string; publicUrl: string }>;
		const variants = {} as Record<ImageVariantName, string>;
		for (const name of VARIANT_ORDER) {
			const declaredBytes = Number(sizes[name]);
			if (!Number.isInteger(declaredBytes) || declaredBytes < 1) {
				return badRequest(`Missing size for "${name}" image variant.`);
			}
			if (declaredBytes > MAX_VARIANT_BYTES) {
				return payloadTooLarge(`"${name}" variant is too large.`);
			}
			uploads[name] = await presign(`${keyPrefix}/${name}-${shortId()}.webp`, "image/webp", { contentLength: declaredBytes });
			variants[name] = uploads[name].publicUrl;
		}
		const attachment: ImageAttachment = {
			kind: "image",
			image: { variants, blurDataURL, width: Math.trunc(width), height: Math.trunc(height), alt: "image" },
		};
		const ticket = createUploadTicket<AttachmentTicketPayload>({ inquiryId, actorId: actor.id, attachment });
		return created({ uploads, contentType: "image/webp", ticket });
	}

	if (json.kind === "file") {
		const mime = typeof json.mime === "string" ? json.mime : "";
		const filename = typeof json.filename === "string" && json.filename.trim() ? json.filename.trim() : "file";
		const sizeBytes = Number(json.sizeBytes);
		if (!isAllowedChatFileMime(mime)) {
			return unsupportedMediaType(`Unsupported type "${mime}".`);
		}
		if (!Number.isInteger(sizeBytes) || sizeBytes < 1) {
			return badRequest("Missing file size.");
		}
		if (sizeBytes > MAX_CHAT_FILE_BYTES) {
			return payloadTooLarge(`File exceeds ${MAX_CHAT_FILE_MB} MB.`);
		}
		const upload = await presign(chatFileKey(keyPrefix, filename), mime, { contentLength: sizeBytes });
		const attachment: FileAttachment = { kind: "file", url: upload.publicUrl, mime, sizeBytes, filename: filename.slice(0, MAX_STORED_FILENAME) };
		const ticket = createUploadTicket<AttachmentTicketPayload>({ inquiryId, actorId: actor.id, attachment });
		return created({ upload, contentType: mime, ticket });
	}

	return badRequest('kind must be "image" or "file".');
}

async function commitAttachment(json: JsonAttachmentBody, existing: InquiryLean, actor: VerifiedUser) {
	const payload = verifyUploadTicket<AttachmentTicketPayload>(json.ticket);
	if (!payload) {
		return badRequest("Upload ticket is invalid or expired. Please attach the file again.");
	}
	if (payload.inquiryId !== existing._id.toString() || payload.actorId !== actor.id) {
		return forbidden("Upload ticket does not belong to this conversation.");
	}

	// Content type + length were signed into the PUT, so the object can't be
	// relabelled; sniffing the bytes is defence in depth. If the public host
	// isn't reachable from the server we rely on the signed headers.
	const probeUrl = payload.attachment.kind === "image" ? payload.attachment.image.variants.full : payload.attachment.url;
	const head = await readUploadedObjectHead(probeUrl);
	if (head) {
		const mismatch =
			payload.attachment.kind === "image"
				? assertContentTypeMatches(head.subarray(0, SNIFF_BYTE_COUNT), "image/webp")
				: fileSignatureMatches(head, payload.attachment.mime)
					? null
					: `File contents do not match declared type "${payload.attachment.mime}".`;
		if (mismatch) {
			await removeAttachmentObjects(payload.attachment);
			return unsupportedMediaType(mismatch);
		}
	} else {
		logger.warn({ inquiryId: payload.inquiryId }, "inquiry-attachment: could not read uploaded object to sniff; relying on signed content type");
	}

	const body = typeof json.body === "string" ? json.body.trim() : "";
	const attachment: ChatAttachment = payload.attachment.kind === "image" ? { kind: "image", image: { ...payload.attachment.image, alt: body || "image" } } : payload.attachment;
	return appendAttachmentMessage(existing, actor, attachment, body);
}

async function removeAttachmentObjects(attachment: ChatAttachment): Promise<void> {
	const storage = await resolveStorageProvider();
	const urls = attachment.kind === "image" ? Object.values(attachment.image.variants) : [attachment.url];
	await Promise.allSettled(urls.map((url) => storage.remove(url)));
}

/** Small-payload fallback: the whole upload travels through the function. */
async function uploadMultipartAttachment(request: Request, existing: InquiryLean, actor: VerifiedUser) {
	const declaredLength = Number(request.headers.get("content-length"));
	if (Number.isFinite(declaredLength) && declaredLength > MAX_SERVER_UPLOAD_BYTES) {
		return payloadTooLarge("Attachment is too large for a server upload. Retry so it uploads directly to storage.");
	}
	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		return badRequest("Expected multipart/form-data body.");
	}

	const body = formData.get("body")?.toString().trim() ?? "";
	const isImage = formData.get("variant_thumb") instanceof File;
	const rawFile = formData.get("file");
	if (!isImage && !(rawFile instanceof File)) {
		return badRequest("Missing `file` field in multipart form data.");
	}

	const storage = await resolveStorageProvider();
	const keyPrefix = chatAttachmentKeyPrefix(existing._id.toString());

	if (isImage) {
		const variants = {} as Record<ImageVariantName, Buffer>;
		for (const name of VARIANT_ORDER) {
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
			alt: body || "image",
			keyPrefix,
			storage,
		});
		return appendAttachmentMessage(existing, actor, { kind: "image", image: stored }, body);
	}

	const file = rawFile as File;
	const fileType = file.type;
	if (!isAllowedChatFileMime(fileType)) {
		return unsupportedMediaType(`Unsupported type "${fileType}".`);
	}
	if (file.size > MAX_SERVER_UPLOAD_BYTES) {
		return payloadTooLarge("Attachment is too large for a server upload. Retry so it uploads directly to storage.");
	}
	const buffer = Buffer.from(await file.arrayBuffer());
	if (!fileSignatureMatches(buffer, fileType)) {
		return unsupportedMediaType(`File contents do not match declared type "${fileType}".`);
	}
	const url = await storage.put(chatFileKey(keyPrefix, file.name), buffer, fileType);
	return appendAttachmentMessage(existing, actor, { kind: "file", url, mime: fileType, sizeBytes: buffer.length, filename: file.name.slice(0, MAX_STORED_FILENAME) }, body);
}

async function appendAttachmentMessage(existing: InquiryLean, actor: VerifiedUser, attachment: ChatAttachment, body: string) {
	const now = new Date();
	const isImage = attachment.kind === "image";
	const previewBody = body || (attachment.kind === "image" ? "(image)" : `(${attachment.filename})`);

	await Inquiry.updateOne(
		{ _id: existing._id },
		{
			$push: {
				messages: {
					author: "agent",
					authorName: actor.name,
					authorUserId: actor.id,
					body: body || (isImage ? "📷" : "📎"),
					attachments: [attachment],
					createdAt: now,
				},
			},
			$set: {
				lastMessageAt: now,
				lastMessagePreview: previewBody.slice(0, MSG_PREVIEW_MAX_LENGTH),
				lastMessageAuthor: "agent",
				unreadByTeam: 0,
				...inquiryStatusPatchAfterMessage(existing?.status, "team"),
				...(existing?.assignedToUserId ? {} : { assignedToUserId: actor.id }),
			},
			$inc: { unreadByCustomer: 1 },
		},
	);

	const refreshed = await Inquiry.findById(existing._id).lean<InquiryLean>();
	if (!refreshed) {
		return serverError("Inquiry vanished");
	}
	const label = refreshed.subjectProductName ? `${refreshed.customerName} · ${refreshed.subjectProductName}` : refreshed.customerName;
	await recordActivity({
		actor,
		action: "updated",
		resourceType: "inquiry",
		resourceId: existing._id.toString(),
		resourceLabel: label,
		detail: "Sent attachment",
	});
	return created(toInquiryLatestPage(refreshed));
}
