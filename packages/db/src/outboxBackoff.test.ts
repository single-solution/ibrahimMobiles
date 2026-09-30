import { describe, expect, it } from "vitest";

import { computeOutboxRetryDelayMs, OUTBOX_MAX_ATTEMPTS } from "./outboxBackoff";

const MINUTE = 60_000;

describe("computeOutboxRetryDelayMs", () => {
	it("backs off after each failed attempt", () => {
		expect(computeOutboxRetryDelayMs(1)).toBe(5 * MINUTE);
		expect(computeOutboxRetryDelayMs(2)).toBe(15 * MINUTE);
		expect(computeOutboxRetryDelayMs(3)).toBe(60 * MINUTE);
		expect(computeOutboxRetryDelayMs(4)).toBe(180 * MINUTE);
		expect(computeOutboxRetryDelayMs(5)).toBe(360 * MINUTE);
	});

	it("gives up once the attempt budget is spent", () => {
		expect(OUTBOX_MAX_ATTEMPTS).toBe(6);
		expect(computeOutboxRetryDelayMs(6)).toBeNull();
		expect(computeOutboxRetryDelayMs(10)).toBeNull();
	});

	it("treats junk input as the first retry", () => {
		expect(computeOutboxRetryDelayMs(0)).toBe(5 * MINUTE);
		expect(computeOutboxRetryDelayMs(Number.NaN)).toBe(5 * MINUTE);
	});
});
