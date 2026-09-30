import { beforeEach, describe, expect, it, vi } from "vitest";

import { decoyPasswordHash, hashPassword, verifyPassword } from "./passwordHash";

describe("passwordHash", () => {
	beforeEach(() => {
		vi.stubEnv("AUTH_SECRET", "test-secret-with-enough-entropy-000000");
	});

	it("hashes in the pbkdf2$iterations$salt$hash format with a random salt", async () => {
		const first = await hashPassword("Password123");
		const second = await hashPassword("Password123");
		expect(first).toMatch(/^pbkdf2\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
		expect(first).not.toBe(second);
	});

	it("verifies the correct password only", async () => {
		const stored = await hashPassword("Password123");
		expect(await verifyPassword("Password123", stored)).toBe(true);
		expect(await verifyPassword("Password124", stored)).toBe(false);
	});

	it("rejects malformed stored hashes", async () => {
		expect(await verifyPassword("x", "")).toBe(false);
		expect(await verifyPassword("x", "bcrypt$10$a$b")).toBe(false);
		expect(await verifyPassword("x", "pbkdf2$0$a$b")).toBe(false);
		expect(await verifyPassword("x", "pbkdf2$abc$a$b")).toBe(false);
	});

	it("peppers with AUTH_SECRET", async () => {
		const stored = await hashPassword("Password123");
		vi.stubEnv("AUTH_SECRET", "another-secret-with-enough-entropy-11111");
		expect(await verifyPassword("Password123", stored)).toBe(false);
	});

	it("returns a stable decoy hash", async () => {
		const decoy = await decoyPasswordHash();
		expect(await decoyPasswordHash()).toBe(decoy);
		expect(decoy.startsWith("pbkdf2$")).toBe(true);
	});
});
