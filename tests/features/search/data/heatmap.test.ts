import { loadHeatmap } from "../../../../src/features/search/data/heatmap";

// Mock ndlFetch so we don't go through real rate limiting / caching
vi.mock("../../../../src/features/search/data/ndl-fetch", () => ({
	ndlFetch: vi.fn(),
}));

import { ndlFetch as mockNdlFetch } from "../../../../src/features/search/data/ndl-fetch";

const ndlFetch = mockNdlFetch as ReturnType<typeof vi.fn>;

const apiConfig = {
	kokkai: "https://kokkai.ndl.go.jp/api",
	teikoku: "https://teikokugikai-i.ndl.go.jp/api/emp",
};

interface Row {
	target: string;
	year: number;
	count: number;
	created_at: string;
}

/** Rows for a range of years, stored in 2026-06 unless stated otherwise. */
function rowsFor(
	target: "kokkai" | "teikoku",
	from: number,
	to: number,
	createdAt = "2026-06-01 00:00:00",
): Row[] {
	const rows: Row[] = [];
	for (let year = from; year <= to; year++) {
		rows.push({ target, year, count: 1, created_at: createdAt });
	}
	return rows;
}

function createDb(rows: unknown[] = [], batchError?: Error) {
	const all = vi.fn().mockResolvedValue({ results: rows });
	const select = vi.fn(() => ({ all }));
	const insert = vi.fn((...values: unknown[]) => values);
	const batch = vi.fn();
	if (batchError) batch.mockRejectedValue(batchError);
	const prepare = vi.fn((sql: string) => ({
		bind: sql.startsWith("SELECT") ? select : insert,
	}));
	const db = { prepare, batch } as unknown as D1Database;
	return { db, all, prepare, select, batch };
}

function speechResponse(count: number): Response {
	return new Response(JSON.stringify({ numberOfRecords: count }));
}

const fetchedUrls = (): URL[] =>
	ndlFetch.mock.calls.map((call) => new URL(call[0] as string));

beforeEach(() => {
	vi.useFakeTimers({ now: new Date("2026-06-01T06:00:00Z") });
	ndlFetch.mockReset();
	ndlFetch.mockImplementation(() => Promise.resolve(speechResponse(5)));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("loadHeatmap: reading", () => {
	it("returns the stored counts without fetching when every year is settled", async () => {
		const { db, batch } = createDb(rowsFor("kokkai", 1947, 2026));

		const { data, error } = await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(error).toBeNull();
		expect(data).toMatchObject({
			totalYears: 80,
			populatedYears: 80,
			complete: true,
		});
		expect(data.entries[0]).toEqual({ year: 1947, count: 1 });
		expect(ndlFetch).not.toHaveBeenCalled();
		expect(batch).not.toHaveBeenCalled();
	});

	it.each([
		["kokkai", ["kokkai"], 80],
		["teikoku", ["teikoku"], 57],
		["both", ["kokkai", "teikoku"], 137],
	] as const)("covers the years of %s", async (target, sources, years) => {
		const { db, prepare, select } = createDb();

		const { data } = await loadHeatmap(db, "憲法", target, apiConfig);

		expect(data.totalYears).toBe(years);
		expect(select).toHaveBeenCalledWith("憲法", ...sources);
		expect(prepare.mock.calls[0]?.[0]).toContain(
			`IN (${sources.map(() => "?").join(", ")})`,
		);
	});

	it("sorts entries by year", async () => {
		const { db } = createDb([
			...rowsFor("kokkai", 1947, 2026),
			...rowsFor("teikoku", 1890, 1946),
		]);

		const { data } = await loadHeatmap(db, "憲法", "both", apiConfig);

		const years = data.entries.map((entry) => entry.year);
		expect(years).toEqual(years.toSorted((a, b) => a - b));
		expect(data.complete).toBe(true);
	});

	it("fetches an unreadable row again", async () => {
		const { db } = createDb([
			...rowsFor("kokkai", 1948, 2026),
			{ target: "kokkai", year: 1947, count: null, created_at: null },
		]);

		const { data } = await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(ndlFetch).toHaveBeenCalledOnce();
		expect(data.entries[0]).toEqual({ year: 1947, count: 5 });
	});

	it("throws when the read fails", async () => {
		const { db, all } = createDb();
		all.mockRejectedValue(new Error("D1 read error"));

		await expect(loadHeatmap(db, "経済", "kokkai", apiConfig)).rejects.toThrow(
			"D1 read error",
		);
	});
});

describe("loadHeatmap: generating", () => {
	it("fetches and stores the first 10 missing years in one write", async () => {
		const { db, batch } = createDb();

		const { data, error } = await loadHeatmap(db, "憲法", "kokkai", apiConfig);

		expect(error).toBeNull();
		expect(batch).toHaveBeenCalledOnce();
		const written = batch.mock.calls[0]?.[0];
		expect(written).toHaveLength(10);
		expect(written[0]).toEqual(["憲法", "kokkai", 1947, 5]);
		expect(written[9]).toEqual(["憲法", "kokkai", 1956, 5]);
		// The result includes them without a second read
		expect(data).toMatchObject({ populatedYears: 10, complete: false });
	});

	it("builds the request URL for one year", async () => {
		const { db } = createDb();

		await loadHeatmap(db, "憲法", "kokkai", apiConfig);

		const [url] = fetchedUrls();
		expect(`${url?.origin}${url?.pathname}`).toBe(
			"https://kokkai.ndl.go.jp/api/speech",
		);
		expect(Object.fromEntries(url?.searchParams ?? [])).toMatchObject({
			any: "憲法",
			from: "1947-01-01",
			until: "1947-12-31",
			maximumRecords: "1",
		});
	});

	it("asks the Imperial Diet API up to 1946 and the National Diet API after", async () => {
		const { db } = createDb(rowsFor("teikoku", 1890, 1941));

		await loadHeatmap(db, "予算", "both", apiConfig);

		expect(
			fetchedUrls().map((url) => [
				url.hostname,
				url.searchParams.get("from")?.slice(0, 4),
			]),
		).toEqual([
			...["1942", "1943", "1944", "1945", "1946"].map((year) => [
				"teikokugikai-i.ndl.go.jp",
				year,
			]),
			...["1947", "1948", "1949", "1950", "1951"].map((year) => [
				"kokkai.ndl.go.jp",
				year,
			]),
		]);
	});
});

describe("loadHeatmap: failures", () => {
	it("stores nothing when the first request fails", async () => {
		const { db, batch } = createDb();
		ndlFetch.mockResolvedValue(
			new Response(null, { status: 500, statusText: "Server Error" }),
		);

		const { data, error } = await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(error).toEqual(
			new Error("National Diet API request failed: 500 Server Error"),
		);
		expect(data.entries).toEqual([]);
		expect(ndlFetch).toHaveBeenCalledOnce();
		expect(batch).not.toHaveBeenCalled();
	});

	it("keeps the years fetched before a failure, including a real 0", async () => {
		const { db, batch } = createDb();
		ndlFetch
			.mockResolvedValueOnce(speechResponse(7))
			.mockResolvedValueOnce(speechResponse(0))
			.mockRejectedValueOnce(new Error("timed out"));

		const { data, error } = await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(error).toEqual(new Error("timed out"));
		expect(batch.mock.calls[0]?.[0]).toEqual([
			["経済", "kokkai", 1947, 7],
			["経済", "kokkai", 1948, 0],
		]);
		expect(data.entries).toEqual([
			{ year: 1947, count: 7 },
			{ year: 1948, count: 0 },
		]);
	});

	it.each([{ invalid: "data" }, null])(
		"does not take %j for a count",
		async (body) => {
			const { db, batch } = createDb();
			ndlFetch.mockResolvedValue(new Response(JSON.stringify(body)));

			const { error } = await loadHeatmap(db, "経済", "kokkai", apiConfig);

			expect(error).toEqual(
				new Error("National Diet API returned no record count"),
			);
			expect(batch).not.toHaveBeenCalled();
		},
	);

	it("returns only what is stored when the write fails", async () => {
		const failure = new Error("D1 write error");
		const { db } = createDb(rowsFor("kokkai", 1947, 1950), failure);

		const { data, error } = await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(error).toBe(failure);
		expect(data.populatedYears).toBe(4);
	});
});

describe("loadHeatmap: provisional counts", () => {
	const past = rowsFor("kokkai", 1947, 2025);

	it("fetches the current year again after 12 hours", async () => {
		const { db, batch } = createDb([
			...past,
			...rowsFor("kokkai", 2026, 2026, "2026-05-31 17:59:59"),
		]);

		const { data } = await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(batch.mock.calls[0]?.[0]).toEqual([["経済", "kokkai", 2026, 5]]);
		expect(data.entries.at(-1)).toEqual({ year: 2026, count: 5 });
		expect(data.complete).toBe(true);
	});

	it("keeps the current year within 12 hours", async () => {
		const { db } = createDb([
			...past,
			...rowsFor("kokkai", 2026, 2026, "2026-05-31 18:00:01"),
		]);

		await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(ndlFetch).not.toHaveBeenCalled();
	});

	it("fetches a past year again when it was counted before the year ended", async () => {
		const { db, batch } = createDb([
			...rowsFor("kokkai", 1947, 2024),
			...rowsFor("kokkai", 2025, 2025, "2025-10-25 03:06:57"),
			...rowsFor("kokkai", 2026, 2026),
		]);

		await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(batch.mock.calls[0]?.[0]).toEqual([["経済", "kokkai", 2025, 5]]);
	});

	it("still shows the old count when the refresh fails", async () => {
		const { db } = createDb([
			...past,
			...rowsFor("kokkai", 2026, 2026, "2026-05-01 00:00:00"),
		]);
		ndlFetch.mockRejectedValue(new Error("timed out"));

		const { data, error } = await loadHeatmap(db, "経済", "kokkai", apiConfig);

		expect(error).toEqual(new Error("timed out"));
		expect(data.complete).toBe(true);
		expect(data.entries.at(-1)).toEqual({ year: 2026, count: 1 });
	});
});
