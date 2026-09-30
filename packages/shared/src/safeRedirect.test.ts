import { describe, expect, it } from "vitest";

import { safeRedirectPath } from "./safeRedirect";

describe("safeRedirectPath", () => {
	it("keeps same-origin relative paths with query and hash", () => {
		expect(safeRedirectPath("/account/orders?page=2#top", "/account")).toBe("/account/orders?page=2#top");
	});

	it.each([
		["protocol-relative", "//evil.com"],
		["backslash trick", "/\\evil.com"],
		["absolute URL", "https://evil.com/path"],
		["javascript scheme", "javascript:alert(1)"],
		["no leading slash", "account"],
		["tab control char", "/\t/evil.com"],
		["newline control char", "/\nfoo"],
		["empty", ""],
		["whitespace", "   "],
	])("rejects %s", (_label, input) => {
		expect(safeRedirectPath(input, "/fallback")).toBe("/fallback");
	});

	it("rejects non-string input", () => {
		expect(safeRedirectPath(undefined, "/x")).toBe("/x");
		expect(safeRedirectPath(null, "/x")).toBe("/x");
		expect(safeRedirectPath(["/a"], "/x")).toBe("/x");
	});

	it("rejects over-long input", () => {
		expect(safeRedirectPath(`/${"a".repeat(3000)}`, "/x")).toBe("/x");
	});

	it("honours disallowPrefixes to prevent redirect loops", () => {
		const options = { disallowPrefixes: ["/account/sign-in", "/account/sign-out"] };
		expect(safeRedirectPath("/account/sign-in?next=/x", "/account", options)).toBe("/account");
		expect(safeRedirectPath("/account/sign-out", "/account", options)).toBe("/account");
		expect(safeRedirectPath("/account/orders", "/account", options)).toBe("/account/orders");
	});

	it("defaults the fallback to /", () => {
		expect(safeRedirectPath("//evil.com")).toBe("/");
	});
});
