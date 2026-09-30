/**
 * ESLint flat config for the workspace packages (`packages/db`,
 * `packages/shared`, `packages/ui`). The Next apps keep their own
 * `apps/*\/eslint.config.mjs` (eslint-config-next); this file only covers
 * framework-light package code.
 *
 * Uses only deps already in the tree (pulled in by eslint-config-next):
 * `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`.
 */
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
	{
		ignores: ["apps/**", "**/node_modules/**", "**/.next/**", "**/dist/**", "scripts/**", "*.config.*"],
	},
	js.configs.recommended,
	...tseslint.configs.recommended,
	{
		files: ["packages/**/*.{ts,tsx}"],
		rules: {
			"no-console": "warn",
			"@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
		},
	},
	{
		files: ["packages/ui/**/*.{ts,tsx}"],
		plugins: { "react-hooks": reactHooks },
		rules: {
			"react-hooks/rules-of-hooks": "error",
			"react-hooks/exhaustive-deps": "warn",
		},
	},
	{
		// The logger is the one place allowed to talk to the console.
		files: ["packages/shared/src/logger.ts"],
		rules: { "no-console": "off" },
	},
	{
		// Vitest specs may use console / loose typing for fixtures.
		files: ["packages/**/*.test.ts"],
		rules: { "no-console": "off", "@typescript-eslint/no-explicit-any": "off" },
	},
);
