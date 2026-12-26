import { describe, expect, it } from "vitest";
import { readSegment, route, toSegment } from "../../../src/shared/lib/route";

describe("route", () => {
	it("builds slashless targets", () => {
		expect(route([])).toBe("/");
		expect(route(["about"])).toBe("/about");
		expect(route(["timeline", "1947-05"])).toBe("/timeline/1947-05");
	});

	it("percent-encodes free text in one segment", () => {
		expect(route(["word", "憲法"])).toBe("/word/%E6%86%B2%E6%B3%95");
		expect(route(["word", "C# & a?b"])).toBe("/word/C%23%20%26%20a%3Fb");
	});

	it("appends the query, and none for an empty one", () => {
		expect(route([], { search: { target: "kokkai" } })).toBe("/?target=kokkai");
		expect(route(["word", "a"], { search: { q: "x&y=/" } })).toBe(
			"/word/a?q=x%26y%3D%2F",
		);
		expect(route(["about"], { search: {} })).toBe("/about");
	});

	it.each(["", ".", "..", "a/b", "a\\b", "%2e", "a:b", " a", "a\tb"])(
		"rejects %j",
		(segment) => {
			expect(() => route(["word", segment])).toThrow(TypeError);
		},
	);
});

describe("toSegment", () => {
	it("keeps ordinary keywords", () => {
		expect(toSegment("憲法 改正")).toBe("憲法 改正");
		expect(toSegment("U.S.A")).toBe("U.S.A");
	});

	it("turns forbidden characters into spaces", () => {
		expect(toSegment("TCP/IP")).toBe("TCP IP");
		expect(toSegment("100%")).toBe("100");
		expect(toSegment("  ../憲法 ")).toBe("憲法");
	});

	it.each(["", "   ", "..", "/", "%"])("returns null for %j", (text) => {
		expect(toSegment(text)).toBeNull();
	});

	it.each(["../a", ". .b", "/ .c", "a\u0000", "\u3000憲法"])(
		"gives route() a segment it admits: %j",
		(text) => {
			const segment = toSegment(text);
			expect(segment).not.toBeNull();
			expect(() => route(["word", segment ?? ""])).not.toThrow();
		},
	);
});

describe("readSegment", () => {
	it("decodes what decodeURI leaves encoded", () => {
		expect(readSegment("C%23")).toBe("C#");
		expect(readSegment("憲法")).toBe("憲法");
	});

	it("accepts a literal percent sign", () => {
		expect(readSegment("100%")).toBe("100");
	});

	it("returns null for a missing or unusable segment", () => {
		expect(readSegment(undefined)).toBeNull();
		expect(readSegment("..")).toBeNull();
		expect(readSegment("%2F")).toBeNull();
	});
});
