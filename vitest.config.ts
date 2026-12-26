import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		globals: true,
		exclude: ["tests/e2e/**", "node_modules/**"],
		coverage: {
			provider: "v8",
			include: ["src/features/*/data/**/*.ts"],
			thresholds: {
				statements: 80,
				branches: 80,
				functions: 80,
				lines: 80,
			},
		},
	},
});
