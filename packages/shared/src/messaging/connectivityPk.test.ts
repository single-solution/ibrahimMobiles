import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_CONNECTIVITY_API_URL, parseConnectivityPkResponse, resolveConnectivityApiUrl, resolveConnectivityPkConfig, sendConnectivityPkMessage } from "./connectivityPk";

describe("parseConnectivityPkResponse", () => {
	it("accepts the documented success shape and plain OK bodies", () => {
		expect(parseConnectivityPkResponse(200, '{"sent":"true","message":"ok","id":12}')).toEqual({ ok: true });
		expect(parseConnectivityPkResponse(200, "OK")).toEqual({ ok: true });
		expect(parseConnectivityPkResponse(200, "")).toEqual({ ok: true });
	});

	it("treats HTTP 200 bodies that carry an error as failures", () => {
		expect(parseConnectivityPkResponse(200, '{"error":"Invalid token"}')).toMatchObject({ ok: false, error: "Invalid token", retryable: false });
		expect(parseConnectivityPkResponse(200, '{"sent":"false","message":"Instance not connected"}')).toMatchObject({ ok: false, error: "Instance not connected" });
		expect(parseConnectivityPkResponse(200, '{"success":false,"message":"No balance"}')).toMatchObject({ ok: false, error: "No balance" });
		expect(parseConnectivityPkResponse(200, '{"status":"error","message":"bad number"}')).toMatchObject({ ok: false, error: "bad number" });
		expect(parseConnectivityPkResponse(200, '{"error":{"to":["invalid"]}}')).toMatchObject({ ok: false });
	});

	it("marks 5xx and 429 as retryable and 4xx as not", () => {
		expect(parseConnectivityPkResponse(503, "")).toMatchObject({ ok: false, retryable: true, status: 503 });
		expect(parseConnectivityPkResponse(429, "")).toMatchObject({ ok: false, retryable: true });
		expect(parseConnectivityPkResponse(401, "")).toMatchObject({ ok: false, retryable: false });
	});
});

describe("resolveConnectivityApiUrl", () => {
	it("only allows https connectivity.pk hosts", () => {
		expect(resolveConnectivityApiUrl("https://api.connectivity.pk/api/messages/chat?x=1")).toBe("https://api.connectivity.pk/api/messages/chat");
		expect(resolveConnectivityApiUrl("https://evil.example/api")).toBe(DEFAULT_CONNECTIVITY_API_URL);
		expect(resolveConnectivityApiUrl("http://connectivity.pk/api")).toBe(DEFAULT_CONNECTIVITY_API_URL);
		expect(resolveConnectivityApiUrl("")).toBe(DEFAULT_CONNECTIVITY_API_URL);
	});
});

describe("resolveConnectivityPkConfig", () => {
	it("returns null without a token", () => {
		expect(resolveConnectivityPkConfig({ connectivityApiKey: "", connectivitySenderId: "", connectivityApiUrl: "" })).toBeNull();
	});
	it("resolves settings values", () => {
		expect(resolveConnectivityPkConfig({ connectivityApiKey: " tok ", connectivitySenderId: "7", connectivityApiUrl: "" })).toEqual({
			token: "tok",
			instanceId: "7",
			apiUrl: DEFAULT_CONNECTIVITY_API_URL,
		});
	});
});

describe("sendConnectivityPkMessage", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("posts form-encoded params and never throws on network errors", async () => {
		const fetchMock = vi.fn().mockResolvedValue(new Response('{"sent":"true"}', { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);
		const result = await sendConnectivityPkMessage({ token: "t", instanceId: "", apiUrl: DEFAULT_CONNECTIVITY_API_URL }, { to: "0320 4862403", body: "hi", purpose: "test" });
		expect(result).toEqual({ ok: true });
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe(DEFAULT_CONNECTIVITY_API_URL);
		const params = new URLSearchParams(String(init.body));
		expect(params.get("to")).toBe("923204862403");
		expect(params.get("instance_id")).toBe("1");

		vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
		const failed = await sendConnectivityPkMessage({ token: "t", instanceId: "", apiUrl: DEFAULT_CONNECTIVITY_API_URL }, { to: "03204862403", body: "hi", purpose: "test" });
		expect(failed).toMatchObject({ ok: false, retryable: true });
	});
});
