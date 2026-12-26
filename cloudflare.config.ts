import { bindings, defineConfig } from "cf/config";

/** Mock NDL API origin for E2E tests (tests/e2e/mock-api-server.mjs). */
const MOCK_API = "http://localhost:4010";

/**
 * Made-up id of the local database. It exists only under .cloudflare/state, and
 * `pnpm db:migrate:local` needs one because `cf d1 migrations` takes no names.
 */
const LOCAL_HEATMAP_DB_ID = "00000000-0000-4000-8000-000000000001";

export default defineConfig((ctx) => ({
	worker: {
		name: "astronoha",
		compatibilityDate: "2026-12-17",
		domains: ["astronoha.app.koji-1009.com"],
		assets: {
			// Prerendered pages are files such as about/index.html. Serve them at the
			// slashless URL that `trailingSlash: "never"` links to, without a redirect.
			htmlHandling: "drop-trailing-slash",
		},
		env: {
			// Production has no id: `cf deploy` connects to the existing database of
			// this name.
			HEATMAP_DB: bindings.d1({
				name: "astronoha-heatmap",
				...(ctx.mode !== "production" && { id: LOCAL_HEATMAP_DB_ID }),
			}),
			// `astro build --mode e2e` points the NDL API clients at the mock server.
			...(ctx.mode === "e2e" && {
				KOKKAI_API_URL: bindings.text(`${MOCK_API}/kokkai`),
				TEIKOKU_API_URL: bindings.text(`${MOCK_API}/teikoku`),
				NDL_OPENSEARCH_URL: bindings.text(`${MOCK_API}/ndl/opensearch`),
				NDL_SRU_URL: bindings.text(`${MOCK_API}/ndl/sru`),
			}),
		},
	},
}));
