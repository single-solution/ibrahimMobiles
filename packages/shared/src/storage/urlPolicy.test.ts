import { afterEach, describe, expect, it, vi } from "vitest";

import { isAllowedStorageObjectUrl } from "./urlPolicy";

describe("isAllowedStorageObjectUrl", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("allows legacy Vercel Blob URLs over https", () => {
		expect(isAllowedStorageObjectUrl("https://abc.public.blob.vercel-storage.com/img.png")).toBe(true);
		expect(isAllowedStorageObjectUrl("http://abc.public.blob.vercel-storage.com/img.png")).toBe(false);
	});

	it("allows URLs under the configured public base", () => {
		vi.stubEnv("AWS_S3_PUBLIC_URL_BASE", "https://cdn.example.com/media/");
		expect(isAllowedStorageObjectUrl("https://cdn.example.com/media/a.png")).toBe(true);
		expect(isAllowedStorageObjectUrl("https://cdn.example.com/other/a.png")).toBe(false);
		expect(isAllowedStorageObjectUrl("https://cdn.example.com/media.evil.com/a.png")).toBe(false);
	});

	it("allows the default S3 bucket URL", () => {
		vi.stubEnv("AWS_S3_PUBLIC_URL_BASE", "");
		vi.stubEnv("AWS_S3_BUCKET", "my-bucket");
		vi.stubEnv("AWS_S3_REGION", "ap-south-1");
		expect(isAllowedStorageObjectUrl("https://my-bucket.s3.ap-south-1.amazonaws.com/a.png")).toBe(true);
		expect(isAllowedStorageObjectUrl("https://other-bucket.s3.ap-south-1.amazonaws.com/a.png")).toBe(false);
	});

	it("rejects arbitrary hosts and garbage", () => {
		vi.stubEnv("AWS_S3_PUBLIC_URL_BASE", "");
		vi.stubEnv("AWS_S3_BUCKET", "");
		expect(isAllowedStorageObjectUrl("https://evil.com/a.png")).toBe(false);
		expect(isAllowedStorageObjectUrl("not a url")).toBe(false);
		expect(isAllowedStorageObjectUrl("javascript:alert(1)")).toBe(false);
	});
});
