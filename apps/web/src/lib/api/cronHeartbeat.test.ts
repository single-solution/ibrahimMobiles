import { describe, expect, it } from "vitest";

import { cronHeartbeatEnvName, resolveCronHeartbeatUrl } from "./cronHeartbeat";

describe("cron heartbeat env", () => {
	it("derives the env name from the job", () => {
		expect(cronHeartbeatEnvName("expire-orders")).toBe("CRON_HEARTBEAT_URL_EXPIRE_ORDERS");
		expect(cronHeartbeatEnvName("health-digest")).toBe("CRON_HEARTBEAT_URL_HEALTH_DIGEST");
	});

	it("accepts only absolute http(s) URLs", () => {
		expect(resolveCronHeartbeatUrl("seo-reconcile", { CRON_HEARTBEAT_URL_SEO_RECONCILE: "https://hc-ping.com/abc" } as unknown as NodeJS.ProcessEnv)).toBe(
			"https://hc-ping.com/abc",
		);
		expect(resolveCronHeartbeatUrl("seo-reconcile", { CRON_HEARTBEAT_URL_SEO_RECONCILE: "/relative" } as unknown as NodeJS.ProcessEnv)).toBeNull();
		expect(resolveCronHeartbeatUrl("seo-reconcile", { CRON_HEARTBEAT_URL_SEO_RECONCILE: "ftp://x.test/a" } as unknown as NodeJS.ProcessEnv)).toBeNull();
		expect(resolveCronHeartbeatUrl("seo-reconcile", {} as unknown as NodeJS.ProcessEnv)).toBeNull();
	});
});
