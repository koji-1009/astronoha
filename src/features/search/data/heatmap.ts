/**
 * Heatmap data access — year-by-year speech counts stored in D1.
 *
 * loadHeatmap() is the only entry point: read the stored counts, fetch the next
 * batch of due years from the NDL APIs, store them, and return the merged result.
 * The page reloads itself until every year is stored.
 */

import { z } from "astro/zod";
import type { SearchTarget } from "../lib/params";
import { ndlFetch } from "./ndl-fetch";
import type { SpeechResponse } from "./schemas";
import { buildSpeechParams } from "./speech-api";

type Source = "kokkai" | "teikoku";
type ApiConfig = Record<Source, string>;

/** One cell of the heatmap: the primary key of a row, without the keyword. */
interface Cell {
	target: Source;
	year: number;
}

interface CellCount extends Cell {
	count: number;
}

export interface HeatmapEntry {
	year: number;
	count: number;
}

export interface HeatmapData {
	entries: HeatmapEntry[];
	totalYears: number;
	populatedYears: number;
	complete: boolean;
}

export interface HeatmapResult {
	data: HeatmapData;
	/** Why the batch stopped early, or null. `data` holds what is stored so far. */
	error: unknown;
}

const API_NAMES: Record<Source, string> = {
	kokkai: "National Diet API",
	teikoku: "Imperial Diet API",
};
const TEIKOKU_START_YEAR = 1890;
/** The National Diet starts here; the Imperial Diet covers the years before. */
const KOKKAI_START_YEAR = 1947;
const BATCH_SIZE = 10;
/** A provisional count is fetched again after this time. */
const PROVISIONAL_TTL_MS = 12 * 60 * 60 * 1000;

const RowSchema = z.object({
	target: z.enum(["kokkai", "teikoku"]),
	year: z.number(),
	count: z.number(),
	/** UTC, as written by datetime('now'): "YYYY-MM-DD HH:MM:SS" */
	created_at: z.string(),
});
type Row = z.infer<typeof RowSchema>;

/** The cells that a complete heatmap has, in year order. */
function expectedCells(target: SearchTarget): Cell[] {
	const cells: Cell[] = [];
	const currentYear = new Date().getFullYear();
	for (let year = TEIKOKU_START_YEAR; year <= currentYear; year++) {
		const source = year < KOKKAI_START_YEAR ? "teikoku" : "kokkai";
		if (target === "both" || target === source) {
			cells.push({ target: source, year });
		}
	}
	return cells;
}

const cellKey = ({ target, year }: Cell): string => `${target}:${year}`;

/** A count taken before its year ended is provisional; later ones are final. */
function isStale(row: Row): boolean {
	const createdAt = new Date(`${row.created_at.replace(" ", "T")}Z`);
	return (
		createdAt.getUTCFullYear() <= row.year &&
		Date.now() - createdAt.getTime() > PROVISIONAL_TTL_MS
	);
}

async function readRows(
	db: D1Database,
	keyword: string,
	target: SearchTarget,
): Promise<Row[]> {
	const sources = target === "both" ? ["kokkai", "teikoku"] : [target];
	const { results } = await db
		.prepare(
			`SELECT target, year, count, created_at FROM heatmap
			 WHERE keyword = ? AND target IN (${sources.map(() => "?").join(", ")})`,
		)
		.bind(keyword, ...sources)
		.all();

	// An unreadable row counts as missing, so it is fetched again and replaced.
	return results.flatMap((row) => {
		const parsed = RowSchema.safeParse(row);
		return parsed.success ? [parsed.data] : [];
	});
}

/** @throws when the API fails: a failure must never be taken for a count of 0. */
async function fetchCount(
	keyword: string,
	{ target, year }: Cell,
	apiConfig: ApiConfig,
): Promise<number> {
	const params = buildSpeechParams({
		keyword,
		from: `${year}-01-01`,
		until: `${year}-12-31`,
		maximumRecords: 1,
	});
	const response = await ndlFetch(
		`${apiConfig[target]}/speech?${params.toString()}`,
	);
	if (!response.ok) {
		throw new Error(
			`${API_NAMES[target]} request failed: ${response.status} ${response.statusText}`,
		);
	}

	const data = (await response.json()) as Partial<SpeechResponse> | null;
	if (typeof data?.numberOfRecords !== "number") {
		throw new Error(`${API_NAMES[target]} returned no record count`);
	}
	return data.numberOfRecords;
}

/** Fetch counts in order, up to the first failure. */
async function fetchCounts(
	keyword: string,
	cells: Cell[],
	apiConfig: ApiConfig,
): Promise<{ counts: CellCount[]; error: unknown }> {
	const counts: CellCount[] = [];
	for (const cell of cells) {
		try {
			counts.push({
				...cell,
				count: await fetchCount(keyword, cell, apiConfig),
			});
		} catch (error) {
			return { counts, error };
		}
	}
	return { counts, error: null };
}

/** The only write to the table. Runs as one transaction. */
async function saveCounts(
	db: D1Database,
	keyword: string,
	counts: CellCount[],
): Promise<void> {
	if (counts.length === 0) return;
	const insert = db.prepare(
		"INSERT OR REPLACE INTO heatmap (keyword, target, year, count) VALUES (?, ?, ?, ?)",
	);
	await db.batch(
		counts.map(({ target, year, count }) =>
			insert.bind(keyword, target, year, count),
		),
	);
}

function toHeatmapData(expected: Cell[], counts: CellCount[]): HeatmapData {
	const countByCell = new Map(
		counts.map((cell) => [cellKey(cell), cell.count]),
	);
	const entries = expected.flatMap((cell) => {
		const count = countByCell.get(cellKey(cell));
		return count === undefined ? [] : [{ year: cell.year, count }];
	});
	return {
		entries,
		totalYears: expected.length,
		populatedYears: entries.length,
		complete: entries.length === expected.length,
	};
}

/**
 * Load the heatmap, storing up to one batch of years that are missing or stale.
 *
 * @throws when the stored counts cannot be read. A failure after that is
 * returned as `error`, together with the counts that are stored.
 */
export async function loadHeatmap(
	db: D1Database,
	keyword: string,
	target: SearchTarget,
	apiConfig: ApiConfig,
): Promise<HeatmapResult> {
	const expected = expectedCells(target);
	const rows = await readRows(db, keyword, target);

	const settled = new Set(
		rows.filter((row) => !isStale(row)).map((row) => cellKey(row)),
	);
	const due = expected.filter((cell) => !settled.has(cellKey(cell)));

	const { counts, error } = await fetchCounts(
		keyword,
		due.slice(0, BATCH_SIZE),
		apiConfig,
	);
	try {
		await saveCounts(db, keyword, counts);
	} catch (saveError) {
		return { data: toHeatmapData(expected, rows), error: saveError };
	}
	return { data: toHeatmapData(expected, [...rows, ...counts]), error };
}
