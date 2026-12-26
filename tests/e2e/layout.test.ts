import { expect, test } from "@playwright/test";
import { ROOT } from "./root";

test.describe("Layout structure (CRZ Layer 1-2)", () => {
	test("header is present on all pages", async ({ page }) => {
		for (const path of [ROOT, "about", "settings", "timeline"]) {
			await page.goto(path);
			await expect(page.locator("header.site-header")).toBeVisible();
		}
	});

	test("footer with attribution is present", async ({ page }) => {
		await page.goto(ROOT);

		const footer = page.locator("footer.site-footer");
		await expect(footer).toBeVisible();

		const footerText = await footer.textContent();
		expect(footerText).toContain("国立国会図書館");
	});

	test("main content area exists", async ({ page }) => {
		await page.goto(ROOT);

		const main = page.locator("main");
		await expect(main).toBeVisible();
	});

	test("on-demand pages are private, with one URL per page", async ({
		request,
	}) => {
		const onDemand = await request.get("timeline");
		expect(onDemand.headers()["cache-control"]).toBe("private, no-store");

		// Prerendered pages answer without a trailing slash and without a redirect
		for (const path of ["about", "settings"]) {
			const prerendered = await request.get(path, { maxRedirects: 0 });
			expect(prerendered.status()).toBe(200);
			expect(prerendered.headers()["cache-control"]).not.toContain("no-store");
		}
	});

	test("navigation links work without JavaScript", async ({ page }) => {
		// Disable JavaScript to test Layer 1
		await page.route("**/*.js", (route) => route.abort());

		await page.goto(ROOT);

		// Navigation should still be rendered as HTML links
		const aboutLink = page.locator('a[href="/about"]');
		await expect(aboutLink).toBeVisible();
	});

	test("search form works without JavaScript (Layer 1)", async ({ page }) => {
		await page.goto(ROOT);

		// Form should be a standard HTML form
		const form = page.locator("form[method='GET']");
		await expect(form).toBeVisible();

		// Input and button should be standard HTML elements
		const input = form.locator("input[type='text']");
		await expect(input).toBeVisible();

		const button = form.locator("button[type='submit']");
		await expect(button).toBeVisible();
	});
});
