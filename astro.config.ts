import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import starbind from "starbind";

export default defineConfig({
	site: "https://astronoha.app.koji-1009.com",
	output: "server",
	trailingSlash: "never",
	// No page reads Astro.session; without this the adapter provisions a KV namespace.
	session: false,
	adapter: cloudflare({
		imageService: "passthrough",
	}),
	integrations: [react(), starbind()],
	build: {
		inlineStylesheets: "always",
	},
});
