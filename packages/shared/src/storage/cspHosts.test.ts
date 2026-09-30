import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { storageMediaCspHosts, storageRemoteHostnames, storageUploadCspHosts } from "./cspHosts";

const STORAGE_ENV = ["AWS_S3_PUBLIC_URL_BASE", "AWS_S3_ENDPOINT", "AWS_S3_BUCKET", "AWS_S3_REGION", "CSP_EXTRA_MEDIA_HOSTS"] as const;

describe("storage CSP hosts", () => {
	beforeEach(() => {
		STORAGE_ENV.forEach((name) => vi.stubEnv(name, ""));
	});
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("falls back to provider wildcards when storage env is unset", () => {
		expect(storageMediaCspHosts()).toContain("https://*.r2.dev");
		expect(storageUploadCspHosts()).toContain("https://*.amazonaws.com");
	});

	it("uses only the configured public base and endpoint", () => {
		vi.stubEnv("AWS_S3_PUBLIC_URL_BASE", "https://media.example.com/products");
		vi.stubEnv("AWS_S3_ENDPOINT", "https://acct.r2.cloudflarestorage.com");
		expect(storageMediaCspHosts()).toEqual(["https://media.example.com", "https://acct.r2.cloudflarestorage.com"]);
		expect(storageUploadCspHosts()).toEqual(["https://acct.r2.cloudflarestorage.com"]);
		expect(storageRemoteHostnames()).toEqual(["media.example.com", "acct.r2.cloudflarestorage.com"]);
	});

	it("derives the AWS bucket host and appends extras", () => {
		vi.stubEnv("AWS_S3_BUCKET", "shop");
		vi.stubEnv("AWS_S3_REGION", "eu-west-1");
		vi.stubEnv("CSP_EXTRA_MEDIA_HOSTS", "pub-123.r2.dev, https://cdn.example.com , not a url");
		expect(storageUploadCspHosts()).toEqual(["https://shop.s3.eu-west-1.amazonaws.com", "https://pub-123.r2.dev", "https://cdn.example.com"]);
	});
});
