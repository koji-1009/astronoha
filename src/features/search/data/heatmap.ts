/**
 * Heatmap data access — year-by-year speech counts stored in D1.
 *
 * Generation is incremental: each request generates a batch of years,
 * and the page auto-refreshes until all years are populated.
 * Past years are immutable (parliamentary records don't change).
 */

import { z } from "astro/zod";
import { ndlFetch } from "./ndl-fetch";
import type { SpeechResponse } from "./schemas";
import { buildSpeechParams } from "./speech-api";

const HeatmapRowSchema = z.object({
	year: z.number(),
	count: z.number(),
});

const ExistingPairSchema = z.object({
	target: z.string(),
	year: z.number(),
	created_at: z.string().optional(),
});

const KOKKAI_START_YEAR = 1947;
const TEIKOKU_START_YEAR = 1890;
const TEIKOKU_END_YEAR = 1947;
const BATCH_SIZE = 10;
/** Stale threshold for the current year's data (12 hours in seconds). */
const CURRENT_YEAR_STALE_S = 12 * 60 * 60;

export interface HeatmapEntry {
	year: number;
	count: number;
}

export interface HeatmapData {
	keyword: string;
	target: "kokkai" | "teikoku" | "both";
	entries: HeatmapEntry[];
	totalYears: number;
	populatedYears: number;
	complete: boolean;
}

function getExpectedYears(target: "kokkai" | "teikoku" | "both"): number[] {
	const currentYear = new Date().getFullYear();
	const years: number[] = [];
	if (target === "kokkai" || target === "both") {
		for (let y = KOKKAI_START_YEAR; y <= currentYear; y++) {
			years.push(y);
		}
	}
	if (target === "teikoku" || target === "both") {
		for (let y = TEIKOKU_START_YEAR; y < TEIKOKU_END_YEAR; y++) {
			if (!years.includes(y)) years.push(y);
		}
	}
	return years.sort((a, b) => a - b);
}

function getApiBaseUrl(
	year: number,
	apiConfig: { kokkai: string; teikoku: string },
): { url: string; apiName: string } | null {
	if (year >= KOKKAI_START_YEAR) {
		return { url: apiConfig.kokkai, apiName: "National Diet API" };
	}
	if (year >= TEIKOKU_START_YEAR && year < TEIKOKU_END_YEAR) {
		return { url: apiConfig.teikoku, apiName: "Imperial Diet API" };
	}
	return null;
}

async function fetchYearCount(
	keyword: string,
	year: number,
	apiConfig: { kokkai: string; teikoku: string },
): Promise<number> {
	const api = getApiBaseUrl(year, apiConfig);
	if (!api) return 0;

	const params = buildSpeechParams({
		keyword,
		from: `${year}-01-01`,
		until: `${year}-12-31`,
		maximumRecords: 1,
	});
	const url = `${api.url}/speech?${params.toString()}`;

	const response = await ndlFetch(url);
	if (!response.ok) {
		throw new Error(
			`${api.apiName} request failed: ${response.status} ${response.statusText}`,
		);
	}

	const data = (await response.json()) as Partial<SpeechResponse> | null;
	if (typeof data?.numberOfRecords !== "number") {
		throw new Error(`${api.apiName} returned no record count`);
	}
	return data.numberOfRecords;
}

/**
 * Get heatmap data from D1. Returns whatever is available.
 */
export async function getHeatmapData(
	db: D1Database,
	keyword: string,
	target: "kokkai" | "teikoku" | "both",
): Promise<HeatmapData> {
	const expectedYears = getExpectedYears(target);
	const targets = target === "both" ? ["kokkai", "teikoku"] : [target];

	const placeholders = targets.map(() => "?").join(", ");
	const result = await db
		.prepare(
			`SELECT year, SUM(count) as count FROM heatmap
			 WHERE keyword = ? AND target IN (${placeholders})
			 GROUP BY year ORDER BY year`,
		)
		.bind(keyword, ...targets)
		.all();

	const entries: HeatmapEntry[] = [];
	for (const row of result.results) {
		const parsed = HeatmapRowSchema.safeParse(row);
		if (parsed.success) {
			entries.push(parsed.data);
		}
	}
	const populatedYears = new Set(entries.map((e) => e.year));

	return {
		keyword,
		target,
		entries,
		totalYears: expectedYears.length,
		populatedYears: populatedYears.size,
		complete: expectedYears.every((y) => populatedYears.has(y)),
	};
}

/**
 * Generate the next batch of missing years. Returns the number of years generated.
 *
 * A failed request ends the batch: the years fetched before it are stored, the
 * failed year stays missing so that a later request retries it, and the error is
 * thrown. It must never be stored as 0, because past years are not fetched again.
 */
export async function generateHeatmapBatch(
	db: D1Database,
	keyword: string,
	target: "kokkai" | "teikoku" | "both",
	apiConfig: { kokkai: string; teikoku: string },
): Promise<number> {
	const expectedYears = getExpectedYears(target);
	const targets = target === "both" ? ["kokkai", "teikoku"] : [target];

	// Find which (target, year) pairs are already populated.
	// Include created_at to detect stale current-year data.
	const existing = await db
		.prepare(
			`SELECT target, year, created_at FROM heatmap
			 WHERE keyword = ? AND target IN (${targets.map(() => "?").join(", ")})`,
		)
		.bind(keyword, ...targets)
		.all();

	const currentYear = new Date().getFullYear();
	const nowEpoch = Date.now();
	const existingSet = new Set<string>();
	for (const row of existing.results) {
		const parsed = ExistingPairSchema.safeParse(row);
		if (!parsed.success) continue;
		const { target: t, year: y, created_at } = parsed.data;
		// Current year data older than CURRENT_YEAR_STALE_S is treated as missing
		// so it gets re-fetched with fresh counts.
		if (y === currentYear && created_at) {
			const createdEpoch = new Date(`${created_at}Z`).getTime();
			if (nowEpoch - createdEpoch > CURRENT_YEAR_STALE_S * 1000) {
				continue; // stale — don't add to existingSet
			}
		}
		existingSet.add(`${t}:${y}`);
	}

	const missing: Array<{ target: "kokkai" | "teikoku"; year: number }> = [];
	for (const year of expectedYears) {
		for (const t of targets) {
			const api = getApiBaseUrl(year, apiConfig);
			if (!api) continue;
			const apiTarget =
				year < TEIKOKU_END_YEAR &&
				year >= TEIKOKU_START_YEAR &&
				year < KOKKAI_START_YEAR
					? "teikoku"
					: "kokkai";
			if (t !== apiTarget) continue;
			if (!existingSet.has(`${t}:${year}`)) {
				missing.push({ target: t as "kokkai" | "teikoku", year });
			}
		}
	}

	if (missing.length === 0) return 0;

	// Generate a batch
	const batch = missing.slice(0, BATCH_SIZE);
	const statements: D1PreparedStatement[] = [];

	let failure: { error: unknown } | null = null;

	for (const { target: t, year } of batch) {
		let count: number;
		try {
			count = await fetchYearCount(keyword, year, apiConfig);
		} catch (error) {
			failure = { error };
			break;
		}
		statements.push(
			db
				.prepare(
					`INSERT OR REPLACE INTO heatmap (keyword, target, year, count)
					 VALUES (?, ?, ?, ?)`,
				)
				.bind(keyword, t, year, count),
		);
	}

	if (statements.length > 0) {
		try {
			await db.batch(statements);
		} catch (error) {
			throw new Error(
				`Heatmap D1 batch insert failed: ${error instanceof Error ? error.message : "Unknown error"}`,
			);
		}
	}

	if (failure) throw failure.error;

	return batch.length;
}
