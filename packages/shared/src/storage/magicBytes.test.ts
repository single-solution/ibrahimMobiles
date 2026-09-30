import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";

import { assertContentTypeMatches, sniffContentType } from "./magicBytes";

const pad = (bytes: number[]) => Buffer.concat([Buffer.from(bytes), Buffer.alloc(32)]);

const SAMPLES = {
	"image/jpeg": pad([0xff, 0xd8, 0xff, 0xe0]),
	"image/png": pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
	"image/webp": Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(20)]),
	"video/mp4": Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom"), Buffer.alloc(20)]),
	"video/webm": pad([0x1a, 0x45, 0xdf, 0xa3]),
	"application/pdf": Buffer.concat([Buffer.from("%PDF-1.7"), Buffer.alloc(24)]),
} as const;

describe("sniffContentType", () => {
	it.each(Object.entries(SAMPLES))("detects %s", (mime, bytes) => {
		expect(sniffContentType(bytes)).toBe(mime);
	});

	it("returns null for unknown or too-short content", () => {
		expect(sniffContentType(Buffer.from("MZ\x90\x00 executable payload"))).toBeNull();
		expect(sniffContentType(Buffer.from([0xff, 0xd8]))).toBeNull();
		expect(sniffContentType(Buffer.from("<svg xmlns=...>"))).toBeNull();
	});
});

describe("assertContentTypeMatches", () => {
	it("accepts matching content", () => {
		expect(assertContentTypeMatches(SAMPLES["image/png"], "image/png")).toBeNull();
	});

	it("rejects a renamed file whose bytes disagree with the claimed MIME", () => {
		expect(assertContentTypeMatches(SAMPLES["application/pdf"], "image/png")).toMatch(/does not match declared type/);
	});

	it("rejects unrecognised content", () => {
		expect(assertContentTypeMatches(Buffer.from("plain text content here"), "image/png")).toMatch(/does not match any supported type/);
	});
});
