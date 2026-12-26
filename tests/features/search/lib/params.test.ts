import { describe, expect, it } from "vitest";
import {
	parsePage,
	parseTarget,
} from "../../../../src/features/search/lib/params";

describe("parseTarget", () => {
	it("accepts the known targets", () => {
		expect(parseTarget("kokkai", "both")).toBe("kokkai");
		expect(parseTarget("teikoku", "both")).toBe("teikoku");
		expect(parseTarget("both", "kokkai")).toBe("both");
	});

	it("falls back for a missing or unknown value", () => {
		expect(parseTarget(null, "both")).toBe("both");
		expect(parseTarget("senate", "kokkai")).toBe("kokkai");
	});
});

describe("parsePage", () => {
	it("reads a positive integer", () => {
		expect(parsePage("1")).toBe(1);
		expect(parsePage("42")).toBe(42);
	});

	it.each([null, "", "0", "-1", "1.5", "abc", "1e3", "99999999"])(
		"treats %j as page 1",
		(value) => {
			expect(parsePage(value)).toBe(1);
		},
	);
});
