import { afterEach, describe, expect, it, vi } from "vitest";

import { requestIdFrom } from "./requestId";

describe("requestIdFrom", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("walks the default header chain", () => {
		vi.stubEnv("REQUEST_ID_HEADER", "");
		expect(requestIdFrom(new Headers({ "x-request-id": "req-1", "x-vercel-id": "vercel-1" }))).toBe("req-1");
		expect(requestIdFrom(new Headers({ "x-vercel-id": "vercel-1", "cf-ray": "ray-1" }))).toBe("vercel-1");
		expect(requestIdFrom({ "cf-ray": "ray-1" })).toBe("ray-1");
		expect(requestIdFrom({ "fly-request-id": ["fly-1"] })).toBe("fly-1");
	});

	it("trusts only REQUEST_ID_HEADER when set", () => {
		vi.stubEnv("REQUEST_ID_HEADER", "CF-Ray");
		expect(requestIdFrom(new Headers({ "x-request-id": "req-1", "cf-ray": "ray-1" }))).toBe("ray-1");
		expect(requestIdFrom(new Headers({ "x-request-id": "req-1" }))).toMatch(/^[0-9a-f-]{36}$/);
	});

	it("falls back to a UUID for missing or oversized ids", () => {
		vi.stubEnv("REQUEST_ID_HEADER", "");
		expect(requestIdFrom(new Headers())).toMatch(/^[0-9a-f-]{36}$/);
		expect(requestIdFrom(new Headers({ "x-request-id": "x".repeat(201) }))).toMatch(/^[0-9a-f-]{36}$/);
	});
});
