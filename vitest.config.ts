import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts"],
		environment: "node",
		// TZ is pinned so tests prove behavior is Asia/Karachi regardless of the host (Vercel runs UTC).
		env: { TZ: "UTC" },
	},
});
