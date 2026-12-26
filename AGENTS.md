# AGENTS.md

Supplementary rules for parallel agent execution on astronoha.

## Common Rules

* All rules in `CLAUDE.md` apply to every agent. This document adds parallel-execution concerns only.
* No two agents edit the same file concurrently.
* Creating new files is unrestricted. Edits to existing files are limited to the agent's assigned scope.
* Run only your own module's tests. The orchestrator runs the full suite.

## Task Scopes

### API Client Task

Owned files: `src/features/search/data/`, `tests/features/search/data/`, `tests/fixtures/`

* Implement and test NDL API clients.
* `ndl-fetch.ts` is the shared fetch layer: API response cache (12h TTL), rate limiting (1s per host), retry (1x), timeout (10s). All NDL API calls must go through `ndlFetch()`.
* Rate limiting/caching/retry tests belong in `ndl-fetch.test.ts` only. Do not duplicate in consumer test files.
* Define Zod schemas.
* Create fixture JSON files.
* Do not modify `src/shared/`, `src/pages/`, or `src/features/*/components/`.

### Speaker Profile Task

Owned files: `src/features/speaker/`, `tests/features/speaker/`

* Speaker name search, aggregation logic, keyword extraction.
* Imports search feature's `data/` (does not modify it).
* NDL Search integration via `search/data/ndl-search.ts`.

### Timeline Task

Owned files: `src/features/timeline/`, `tests/features/timeline/`

* Publication year query construction and date merge logic.
* Imports search feature's `data/kokkai.ts`, `data/teikoku.ts`, `data/ndl-search.ts` (does not modify them).

### Theme / Design Task

Owned files: `src/styles/`, `src/i18n/`

* MD3 token CSS definitions.
* MD3 color tokens are static (fixed seed color #316745 千歳緑 in global.css).
* Global CSS.

### Page / Routing Task

Owned files: `src/pages/`, `src/shared/`, `src/features/*/components/` (`.astro` files), `src/features/*/lib/`, `src/middleware.ts`

* Astro page implementation (word/, speaker/, timeline/) and the components extracted from pages.
* Layout definitions.
* Links and redirects go through `route()` in `src/shared/lib/route.ts`.
* Middleware: Cloudflare env bindings and the cache policy.
* Calls API clients via import only. Does not modify API clients.

### Island Task

Owned files: `src/features/*/components/` (`.tsx` files)

* React Island component implementation.
* Chrome built-in AI (Prompt API) integration.
* Islands receive data via props. Does not modify SSR-side code.

## NDL API Real Requests

* When hitting NDL APIs during development, respect rate limits (wait several seconds between requests).
* Tests must never hit NDL APIs. Use mocks.
* Fixture updates (fetching real API responses) are done manually and committed to `tests/fixtures/`.

## E2E Tests

Owned files: `tests/e2e/`, `playwright.config.ts`

* Playwright + Chromium. Run with `pnpm e2e` (requires `pnpm build --mode e2e` first, which binds the mock API URLs).
* `tests/e2e/mock-api-server.mjs` provides a local mock NDL API (port 4010). `astro preview` serves the build (port 4321). Both are launched automatically by Playwright's `webServer` config.
* Address pages relative to `baseURL`, without a leading slash (`page.goto("about")`). The top page is `ROOT` from `tests/e2e/root.ts`.
* E2E tests cover: navigation, search results, search target, pagination, speech detail, speaker profile, timeline, settings persistence, error states, theme, a11y, layout.
* Never hit real NDL APIs from E2E. The mock server returns fixture responses.
* E2E test scope is cross-cutting — it is not assigned to a single task. The orchestrator runs E2E after all tasks complete.

## Build Verification

* After changes in your scope, confirm `pnpm check` and `pnpm build` pass.
* Confirm no Biome errors with `pnpm lint`.
