/**
 * Static limits + variant ladder for the upload pipeline.
 *
 * The numbers here match upload pipeline limits. Each variant
 * targets a specific surface so the storefront never pulls a 2400w hero
 * to render a 96px gallery thumbnail.
 *
 * Shared by the browser encoder (`imageEncoder.ts`) and the server store
 * step (`storeImage.ts`) so both agree on the ladder and caps.
 */

export const MAX_IMAGE_MB = 12;
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;
/** Per-variant upload cap — a 2400w WebP is well under this. */
export const MAX_VARIANT_BYTES = 8 * 1024 * 1024;
export const MAX_VIDEO_MB = 64;
export const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;

/**
 * Serverless hosts cap request bodies (4.5 MB on Vercel), so the limit is
 * kept below that to stay portable across hosts. Anything larger must go
 * browser → R2 via a presigned PUT; the multipart fallback is only used
 * below this size.
 */
export const MAX_SERVER_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Raster types accepted for images (never SVG/HTML — they execute on the public host). */
export const ALLOWED_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIME)[number];

export const ALLOWED_VIDEO_MIME = ["video/mp4", "video/webm"] as const;
export type AllowedVideoMime = (typeof ALLOWED_VIDEO_MIME)[number];

/**
 * Variant ladder. Never upscaled — a 400w source still produces a 400w
 * `card` and `detail` (the encoder clamps to source width), and `full`
 * falls back to the source width.
 */
export const IMAGE_VARIANT_WIDTHS = {
	thumb: 160,
	card: 480,
	detail: 1080,
	full: 2400,
} as const;
export type ImageVariantName = keyof typeof IMAGE_VARIANT_WIDTHS;

export const WEBP_QUALITY = 78;

/** Dimension (square) used to generate the inline blur placeholder. */
export const BLURHASH_DIMENSION = 32;

/** Number of upload requests allowed per minute per actor. */
export const UPLOAD_RATE_LIMIT_PER_MINUTE = 30;
