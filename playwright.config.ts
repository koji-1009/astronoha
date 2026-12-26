import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "./tests/e2e",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 1 : undefined,
	reporter: "html",
	use: {
		// The origin followed by `base`. Tests address pages relative to it ("about"),
		// and the top page as ROOT in tests/e2e/root.ts.
		baseURL: "http://localhost:4321/",
		trace: "on-first-retry",
	},
	webServer: [
		{
			command: "node tests/e2e/mock-api-server.mjs",
			url: "http://localhost:4010/health",
			reuseExistingServer: !process.env.CI,
		},
		{
			// Serves the build made by `pnpm build --mode e2e`. --ignore-lock keeps the
			// server in the foreground when a coding agent runs the tests.
			command: "node_modules/.bin/astro preview --ignore-lock",
			url: "http://localhost:4321",
			reuseExistingServer: !process.env.CI,
			timeout: 30000,
		},
	],
	projects: [
		{
			name: "chromium",
			use: {
				browserName: "chromium",
				// Book covers point at the real NDL. Tests must never reach it.
				launchOptions: {
					args: ["--host-resolver-rules=MAP *.ndl.go.jp ~NOTFOUND"],
				},
			},
		},
	],
});
