/**
 * Validation helpers shared by the inquiry attachment upload paths
 * (presigned direct-to-R2 and the small multipart fallback).
 */

export const ALLOWED_CHAT_FILE_MIME = [
	"application/pdf",
	"application/msword",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	"application/vnd.ms-excel",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"text/plain",
] as const;
export type AllowedChatFileMime = (typeof ALLOWED_CHAT_FILE_MIME)[number];

export const MAX_CHAT_FILE_MB = 64;
export const MAX_CHAT_FILE_BYTES = MAX_CHAT_FILE_MB * 1024 * 1024;

const MAX_SAFE_FILENAME = 200;
export const MAX_STORED_FILENAME = 240;

export function isAllowedChatFileMime(mime: string): mime is AllowedChatFileMime {
	return (ALLOWED_CHAT_FILE_MIME as readonly string[]).includes(mime);
}

export function chatAttachmentKeyPrefix(inquiryId: string): string {
	return `chat/${inquiryId}/${new Date().toISOString().slice(0, 10)}`;
}

export function chatFileKey(keyPrefix: string, filename: string): string {
	const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, MAX_SAFE_FILENAME) || "file";
	return `${keyPrefix}/file-${Date.now().toString(36)}-${safeName}`;
}

/**
 * Verify a non-image upload's leading bytes match its declared MIME so a
 * forged Content-Type can't smuggle arbitrary content past the allowlist.
 * `text/plain` has no reliable signature, so it's accepted as-is.
 */
export function fileSignatureMatches(buffer: Buffer, mime: string): boolean {
	const startsWith = (signature: number[]): boolean => signature.every((byte, index) => buffer[index] === byte);
	switch (mime) {
		case "application/pdf":
			return startsWith([0x25, 0x50, 0x44, 0x46]); // %PDF
		case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
		case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
			return startsWith([0x50, 0x4b, 0x03, 0x04]); // PK.. (Office Open XML = ZIP)
		case "application/msword":
		case "application/vnd.ms-excel":
			return startsWith([0xd0, 0xcf, 0x11, 0xe0]); // OLE2 compound file
		case "text/plain":
			return true;
		default:
			return false;
	}
}
