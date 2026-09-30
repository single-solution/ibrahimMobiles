import { describe, expect, it } from "vitest";
import { formatPrice } from "@store/shared";

import { describeCustomerPaymentLine } from "./paymentLine";

describe("describeCustomerPaymentLine", () => {
	it("describes refunded and cancelled orders without claiming payment", () => {
		expect(describeCustomerPaymentLine({ payment: "bank-transfer", status: "refunded", totalRupees: 1000, refundedRupees: 400 })).toBe(
			`Refunded — ${formatPrice(400)} returned to you`,
		);
		expect(describeCustomerPaymentLine({ payment: "bank-transfer", status: "refunded", totalRupees: 1000 })).toBe(`Refunded — ${formatPrice(1000)} returned to you`);
		expect(describeCustomerPaymentLine({ payment: "cod", status: "cancelled", totalRupees: 1000 })).toBe("Cash on delivery · order cancelled");
	});

	it("covers COD and bank transfer states", () => {
		expect(describeCustomerPaymentLine({ payment: "cod", status: "confirmed", totalRupees: 1000, balanceDueRupees: 600 })).toBe(
			`Cash on delivery — pay ${formatPrice(600)} when you receive it`,
		);
		expect(describeCustomerPaymentLine({ payment: "cod", status: "delivered", totalRupees: 1000, balanceDueRupees: 0 })).toBe("Paid in cash on delivery");
		expect(describeCustomerPaymentLine({ payment: "bank-transfer", status: "pending-payment", totalRupees: 1000 })).toMatch(/upload your screenshot/);
		expect(describeCustomerPaymentLine({ payment: "bank-transfer", status: "pending-payment", totalRupees: 1000, hasPaymentProof: true })).toMatch(/verifying/);
		expect(describeCustomerPaymentLine({ payment: "bank-transfer", status: "delivered", totalRupees: 1000 })).toBe("Paid by bank transfer");
	});

	it("renders legacy card orders sensibly", () => {
		expect(describeCustomerPaymentLine({ payment: "card", status: "pending-payment", totalRupees: 1000 })).toBe("Payment pending — message us to complete it");
		expect(describeCustomerPaymentLine({ payment: "card", status: "delivered", totalRupees: 1000 })).toBe("Paid online");
	});
});
