import { defineMiddleware, sequence } from "astro:middleware";
import { apiConfig } from "./features/search/data/api-config";

// Apply Cloudflare env bindings to shared apiConfig once.
// In workerd, process.env is per-module and not shared, but module
// exports (apiConfig) are shared across the isolate.
let envApplied = false;
async function applyCloudflareEnv(): Promise<void> {
	if (envApplied) return;
	try {
		const { env } = await import("cloudflare:workers");
		envApplied = true;
		// Declared only in the e2e mode of cloudflare.config.ts
		const vars: {
			KOKKAI_API_URL?: unknown;
			TEIKOKU_API_URL?: unknown;
			NDL_OPENSEARCH_URL?: unknown;
			NDL_SRU_URL?: unknown;
		} = env;
		if (typeof vars.KOKKAI_API_URL === "string")
			apiConfig.kokkai = vars.KOKKAI_API_URL;
		if (typeof vars.TEIKOKU_API_URL === "string")
			apiConfig.teikoku = vars.TEIKOKU_API_URL;
		if (typeof vars.NDL_OPENSEARCH_URL === "string")
			apiConfig.opensearch = vars.NDL_OPENSEARCH_URL;
		if (typeof vars.NDL_SRU_URL === "string") apiConfig.sru = vars.NDL_SRU_URL;
	} catch {
		// Not running in workerd — defaults are used
	}
}

const cloudflareEnv = defineMiddleware(async (_context, next) => {
	if (!envApplied) await applyCloudflareEnv();

	return next();
});

// On-demand responses are private unless the page or island opted into sharing.
const cachePolicy = defineMiddleware(async (context, next) => {
	const response = await next();
	if (!context.isPrerendered && !response.headers.has("Cache-Control")) {
		response.headers.set("Cache-Control", "private, no-store");
	}
	// Astro's route cache never stores anything but a 200.
	if (context.cache?.enabled && response.status !== 200) {
		context.cache.set(false);
	}
	return response;
});

export const onRequest = sequence(cloudflareEnv, cachePolicy);
