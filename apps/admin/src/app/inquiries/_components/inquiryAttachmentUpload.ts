"use client";

import { apiFetch } from "@/lib/api";
import { encodeImageVariants } from "@/components/shared/uploads/imageEncoder";
import { ALLOWED_IMAGE_MIME, MAX_SERVER_UPLOAD_BYTES } from "@/lib/uploads/limits";
import type { AdminInquiry } from "@/types/models";

const VARIANT_NAMES = ["thumb", "card", "detail", "full"] as const;
type VariantName = (typeof VARIANT_NAMES)[number];

interface Ticket {
	uploadUrl: string;
	publicUrl: string;
}

async function putToStorage(ticket: Ticket, body: Blob, contentType: string): Promise<void> {
	const res = await fetch(ticket.uploadUrl, { method: "PUT", body, headers: { "Content-Type": contentType } });
	if (!res.ok) {
		throw new Error(`Direct upload failed (${res.status})`);
	}
}

function isImageFile(file: File): boolean {
	return ALLOWED_IMAGE_MIME.includes(file.type as (typeof ALLOWED_IMAGE_MIME)[number]);
}

/**
 * Send one attachment on an inquiry thread. Bytes go browser → R2 via
 * presigned PUTs (content type + length signed), then a small JSON commit
 * posts the message. Falls back to a multipart upload only when the payload
 * fits under the function body limit (e.g. storage CORS not configured).
 */
export async function uploadInquiryAttachment(inquiryId: string, file: File): Promise<AdminInquiry> {
	const endpoint = `/api/inquiries/${inquiryId}/attachments`;
	const encoded = isImageFile(file) ? await encodeImageVariants(file) : null;
	const contentType = file.type || "application/octet-stream";

	let directError: unknown = null;
	try {
		let ticket: string;
		if (encoded) {
			const presigned = await apiFetch<{ uploads: Record<VariantName, Ticket>; contentType: string; ticket: string }>(endpoint, {
				method: "POST",
				json: {
					action: "presign",
					kind: "image",
					sizes: Object.fromEntries(VARIANT_NAMES.map((name) => [name, encoded.variants[name].size])),
					blurDataURL: encoded.blurDataURL,
					width: encoded.width,
					height: encoded.height,
				},
			});
			await Promise.all(VARIANT_NAMES.map((name) => putToStorage(presigned.uploads[name], encoded.variants[name], presigned.contentType)));
			ticket = presigned.ticket;
		} else {
			const presigned = await apiFetch<{ upload: Ticket; contentType: string; ticket: string }>(endpoint, {
				method: "POST",
				json: { action: "presign", kind: "file", filename: file.name, mime: contentType, sizeBytes: file.size },
			});
			await putToStorage(presigned.upload, file, presigned.contentType);
			ticket = presigned.ticket;
		}
		return await apiFetch<AdminInquiry>(endpoint, { method: "POST", json: { action: "commit", ticket } });
	} catch (error) {
		directError = error;
	}

	const totalBytes = encoded ? VARIANT_NAMES.reduce((sum, name) => sum + encoded.variants[name].size, 0) : file.size;
	if (totalBytes > MAX_SERVER_UPLOAD_BYTES) {
		throw directError instanceof Error ? directError : new Error("Failed to send attachment");
	}
	const formData = new FormData();
	if (encoded) {
		for (const name of VARIANT_NAMES) {
			formData.set(`variant_${name}`, encoded.variants[name], `${name}.webp`);
		}
		formData.set("blurDataURL", encoded.blurDataURL);
		formData.set("width", String(encoded.width));
		formData.set("height", String(encoded.height));
	} else {
		formData.set("file", file);
	}
	return apiFetch<AdminInquiry>(endpoint, { method: "POST", body: formData });
}
