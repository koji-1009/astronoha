/**
 * Internal link builder (CRZ: Navigation), written for `trailingSlash: "never"`.
 *
 * Keywords and speaker names are path segments here, so SEGMENT admits any text
 * except what could change the path or not survive Astro's repeated decoding of it:
 * "", a leading "." or space, "/", "\", "%", ":", and control characters.
 * Free text goes through `toSegment()` first; `route()` throws on the rest.
 */

const SEGMENT = /^[^\s./\\%:\p{Cc}][^/\\%:\p{Cc}]*$/u;
const FORBIDDEN = /[/\\%:\p{Cc}]+/gu;

function allow(pattern: RegExp, value: string): string {
	const match = pattern.exec(value);
	if (match === null) {
		throw new TypeError(`Not allowed in a target: ${JSON.stringify(value)}`);
	}
	return match[0];
}

// BASE_URL has no trailing "/" under "never" except at the root.
// The origin is a placeholder: only the path and query are returned.
const BASE_URL = import.meta.env.BASE_URL;
const BASE = new URL(
	BASE_URL.endsWith("/") ? BASE_URL : `${BASE_URL}/`,
	"http://base.invalid",
);

/** route(["word", keyword]), route([]) for the root, { search: { q } }. */
export function route(
	segments: readonly string[],
	options: { search?: Record<string, string> } = {},
): string {
	const path = Array.from(segments, (segment) =>
		encodeURIComponent(allow(SEGMENT, segment)),
	).join("/");
	const url = new URL(path || BASE_URL, BASE);
	for (const [key, value] of Object.entries(options.search ?? {})) {
		url.searchParams.append(allow(SEGMENT, key), value);
	}
	return url.pathname + url.search;
}

/**
 * Turn free text into a segment `route()` admits. Forbidden characters become
 * spaces, which NDL APIs read as a term separator. Null when nothing is left.
 */
export function toSegment(text: string): string | null {
	const segment = text.replace(FORBIDDEN, " ").replace(/^[\s.]+|\s+$/gu, "");
	return segment === "" ? null : segment;
}

/**
 * Read a free-text dynamic segment from `Astro.params`. Astro decodes the path with
 * `decodeURI`, which leaves reserved characters such as "%3F" encoded.
 */
export function readSegment(param: string | undefined): string | null {
	if (param === undefined) return null;
	try {
		return toSegment(decodeURIComponent(param));
	} catch {
		// A literal "%" in the decoded path
		return toSegment(param);
	}
}
