import { describe, expect, it } from "vitest";

import { escapeHtml, formatFromAddress, renderBrandedEmailHtml } from "./emailTemplate";

describe("renderBrandedEmailHtml", () => {
	it("escapes text, links URLs and shows the brand", () => {
		const html = renderBrandedEmailHtml({ brand: "Acme <Phones>", subject: "Hi", text: "Order <b>1</b>\nOpen https://shop.example/a?b=1\n\nThanks" });
		expect(html).toContain("Acme &lt;Phones&gt;");
		expect(html).toContain("Order &lt;b&gt;1&lt;/b&gt;<br>");
		expect(html).toContain('<a href="https://shop.example/a?b=1"');
		expect(html).not.toContain("<b>1</b>");
	});
});

describe("formatFromAddress", () => {
	it("adds the brand as the display name", () => {
		expect(formatFromAddress("orders@shop.example", 'Acme "Phones"')).toBe('"Acme Phones" <orders@shop.example>');
		expect(formatFromAddress("Shop <orders@shop.example>", "Acme")).toBe("Shop <orders@shop.example>");
		expect(formatFromAddress("orders@shop.example", "")).toBe("orders@shop.example");
	});

	it("escapes HTML", () => {
		expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
	});
});
