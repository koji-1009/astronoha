import { ui } from "../../../i18n/ui";

/** Query params shared by the search, results, and heatmap pages. */

export type SearchTarget = "kokkai" | "teikoku" | "both";

export function parseTarget(
	value: string | null,
	fallback: SearchTarget,
): SearchTarget {
	return value === "kokkai" || value === "teikoku" || value === "both"
		? value
		: fallback;
}

export const TARGET_LABELS: Record<SearchTarget, string> = {
	both: ui.search.targetBoth,
	kokkai: ui.search.targetKokkai,
	teikoku: ui.search.targetTeikoku,
};

/** Page number from a query param; anything that is not a positive integer is page 1. */
export function parsePage(value: string | null): number {
	return value !== null && /^[1-9]\d{0,6}$/.test(value) ? Number(value) : 1;
}
