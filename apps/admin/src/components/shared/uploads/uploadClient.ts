"use client";

/**
 * Shared client-side helpers for the upload components. Wraps the
 * `POST /api/uploads` and `POST /api/uploads/deletions` endpoints so
 * callers don't repeat the FormData / JSON shapes inline.
 */

import type { StoredImage } from "@store/shared";

import { encodeImageVariants } from "./imageEncoder";

export interface UploadImageOptions {
	file: File;
	altTextBase?: string;
	subjectKind?: string;
	subjectId?: string;
}

export interface UploadVideoResult {
	url: string;
	contentType: string;
	sizeBytes: number;
}

export interface UploadVideoOptions {
	file: File;
	subjectKind?: string;
	subjectId?: string;
}

async function postUpload(form: FormData): Promise<unknown> {
	const res = await fetch("/api/uploads", {
		method: "POST",
		body: form,
		credentials: "same-origin",
	});
	if (!res.ok) {
		let message = `Upload failed (${res.status})`;
		try {
			const body = (await res.json()) as { error?: string };
			if (body?.error) message = body.error;
		} catch {
			/* swallow JSON parse errors */
		}
		throw new Error(message);
	}
	return res.json();
}

/** Mirrors `MAX_SERVER_UPLOAD_BYTES` — the multipart fallback only runs
 *  below the smallest common serverless body limit (4.5 MB on Vercel). */
const MAX_SERVER_UPLOAD_BYTES = 4 * 1024 * 1024;

const IMAGE_VARIANT_NAMES = ["thumb", "card", "detail", "full"] as const;
type ImageVariantKey = (typeof IMAGE_VARIANT_NAMES)[number];

interface PresignedTicket {
	uploadUrl: string;
	publicUrl: string;
}

interface PresignedImageResponse {
	uploads: Record<ImageVariantKey, PresignedTicket>;
	contentType: string;
	image: StoredImage;
}

function appendSubject(form: FormData, subjectKind?: string, subjectId?: string): void {
	if (subjectKind) form.set("subjectKind", subjectKind);
	if (subjectId) form.set("subjectId", subjectId);
}

/** Browser → R2 PUT against a presigned ticket. Throws on network/CORS or non-2xx. */
async function putToStorage(ticket: PresignedTicket, body: Blob, contentType: string): Promise<void> {
	const res = await fetch(ticket.uploadUrl, {
		method: "PUT",
		body,
		headers: { "Content-Type": contentType },
	});
	if (!res.ok) {
		throw new Error(`Direct upload failed (${res.status})`);
	}
}

export async function uploadImage(options: UploadImageOptions): Promise<StoredImage> {
	// Variants are encoded in the browser at full quality and sent straight to
	// R2 via presigned PUTs, so the 4 variants never hit the function body limit.
	const encoded = await encodeImageVariants(options.file);
	const altTextBase = options.altTextBase || options.file.name.replace(/\.[^.]+$/, "");

	const presignForm = new FormData();
	presignForm.set("kind", "presigned");
	presignForm.set("mediaKind", "image");
	presignForm.set("contentType", "image/webp");
	for (const name of IMAGE_VARIANT_NAMES) {
		presignForm.set(`size_${name}`, String(encoded.variants[name].size));
	}
	presignForm.set("blurDataURL", encoded.blurDataURL);
	presignForm.set("width", String(encoded.width));
	presignForm.set("height", String(encoded.height));
	presignForm.set("altTextBase", altTextBase);
	appendSubject(presignForm, options.subjectKind, options.subjectId);

	const totalBytes = IMAGE_VARIANT_NAMES.reduce((sum, name) => sum + encoded.variants[name].size, 0);
	let directError: unknown = null;
	try {
		const presigned = (await postUpload(presignForm)) as PresignedImageResponse;
		await Promise.all(IMAGE_VARIANT_NAMES.map((name) => putToStorage(presigned.uploads[name], encoded.variants[name], presigned.contentType)));
		return presigned.image;
	} catch (error) {
		directError = error;
	}

	// Fallback for small images only (e.g. storage CORS not configured yet).
	if (totalBytes > MAX_SERVER_UPLOAD_BYTES) {
		throw directError instanceof Error ? directError : new Error("Upload failed. Please try again.");
	}
	const form = new FormData();
	form.set("kind", "image");
	form.set("variant_thumb", encoded.variants.thumb, "thumb.webp");
	form.set("variant_card", encoded.variants.card, "card.webp");
	form.set("variant_detail", encoded.variants.detail, "detail.webp");
	form.set("variant_full", encoded.variants.full, "full.webp");
	form.set("blurDataURL", encoded.blurDataURL);
	form.set("width", String(encoded.width));
	form.set("height", String(encoded.height));
	form.set("altTextBase", altTextBase);
	appendSubject(form, options.subjectKind, options.subjectId);
	return (await postUpload(form)) as StoredImage;
}

export async function uploadVideo(options: UploadVideoOptions): Promise<UploadVideoResult> {
	// The original file is uploaded untouched (no re-encode) straight to R2.
	const contentType = options.file.type || "video/mp4";
	const presignForm = new FormData();
	presignForm.set("kind", "presigned");
	presignForm.set("mediaKind", "video");
	presignForm.set("contentType", contentType);
	presignForm.set("sizeBytes", String(options.file.size));
	appendSubject(presignForm, options.subjectKind, options.subjectId);

	let directError: unknown = null;
	try {
		const presigned = (await postUpload(presignForm)) as PresignedTicket;
		await putToStorage(presigned, options.file, contentType);
		return { url: presigned.publicUrl, contentType, sizeBytes: options.file.size };
	} catch (error) {
		directError = error;
	}

	// Server fallback only fits under the function body limit.
	if (options.file.size > MAX_SERVER_UPLOAD_BYTES) {
		throw directError instanceof Error ? directError : new Error("Upload failed. Please try again.");
	}
	const form = new FormData();
	form.set("file", options.file);
	form.set("kind", "video");
	appendSubject(form, options.subjectKind, options.subjectId);
	return (await postUpload(form)) as UploadVideoResult;
}

export async function removeStoredUrls(urls: string[]): Promise<void> {
	if (urls.length === 0) return;
	try {
		await fetch("/api/uploads/deletions", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ urls }),
			credentials: "same-origin",
		});
	} catch {
		// Best-effort. Logging happens server-side.
	}
}

export function collectStoredImageUrls(image: StoredImage): string[] {
	return [image.variants.thumb, image.variants.card, image.variants.detail, image.variants.full];
}
