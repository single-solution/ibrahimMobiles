import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts"],
		environment: "node",
		// TZ is pinned to UTC (like most hosts) so tests prove store-zone behavior (default Asia/Karachi) regardless of the machine.
		env: { TZ: "UTC" },
	},
});
