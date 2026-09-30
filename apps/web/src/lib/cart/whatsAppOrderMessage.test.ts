import { describe, expect, it } from "vitest";
import { formatPrice } from "@store/shared";

import { buildWhatsAppOrderMessage } from "./whatsAppOrderMessage";

describe("buildWhatsAppOrderMessage", () => {
	it("lists every line with options and the cart total", () => {
		const message = buildWhatsAppOrderMessage(
			[
				{ productName: "iPhone 13", quantity: 1, unitPriceRupees: 100_000, attributes: { storage: "128GB", colour: ["Blue"] } },
				{ productName: "Cable", quantity: 2, unitPriceRupees: 500 },
			],
			"Acme",
		);
		expect(message).toContain("Salam Acme!");
		expect(message).toContain(`• 1 × iPhone 13 (128GB, Blue) — ${formatPrice(100_000)}`);
		expect(message).toContain(`• 2 × Cable — ${formatPrice(1_000)}`);
		expect(message).toContain(`Cart total: ${formatPrice(101_000)}`);
	});

	it("caps very long carts", () => {
		const lines = Array.from({ length: 25 }, (_, index) => ({ productName: `Item ${index}`, quantity: 1, unitPriceRupees: 10 }));
		expect(buildWhatsAppOrderMessage(lines, "")).toContain("…and 5 more");
	});
});
