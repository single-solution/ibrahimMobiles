import { describe, expect, it } from "vitest";

import { PAYMENT_PROOF_MAX_BYTES, sanitizePaymentReference, validatePaymentProofFile } from "./paymentProof";

describe("validatePaymentProofFile", () => {
	it("accepts small images", () => {
		expect(validatePaymentProofFile({ type: "image/jpeg", size: 1000 })).toBeNull();
		expect(validatePaymentProofFile({ type: "image/webp", size: PAYMENT_PROOF_MAX_BYTES })).toBeNull();
	});
	it("rejects other types, empty and oversized files", () => {
		expect(validatePaymentProofFile({ type: "image/svg+xml", size: 10 })).toMatch(/JPG/);
		expect(validatePaymentProofFile({ type: "application/pdf", size: 10 })).toMatch(/JPG/);
		expect(validatePaymentProofFile({ type: "image/png", size: 0 })).toMatch(/empty/);
		expect(validatePaymentProofFile({ type: "image/png", size: PAYMENT_PROOF_MAX_BYTES + 1 })).toMatch(/5 MB/);
	});
});

describe("sanitizePaymentReference", () => {
	it("trims, flattens and caps", () => {
		expect(sanitizePaymentReference("  TX-123  ")).toBe("TX-123");
		expect(sanitizePaymentReference("TX\n123")).toBe("TX 123");
		expect(sanitizePaymentReference("   ")).toBeUndefined();
		expect(sanitizePaymentReference(5)).toBeUndefined();
		expect(sanitizePaymentReference("x".repeat(200))).toHaveLength(120);
	});
});
