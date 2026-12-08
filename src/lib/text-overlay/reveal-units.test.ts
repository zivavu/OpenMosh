import { describe, expect, it } from "bun:test";
import { revealUnitMap, type RevealUnit } from "./reveal-units";

/** Each unit's text, in order. */
function units(text: string, unit: RevealUnit): string[] {
	const { stream, unitOf, count } = revealUnitMap(text, unit);
	const out = Array.from({ length: count }, () => "");
	for (let i = 0; i < stream.length; i++)
		if (unitOf[i] >= 0) out[unitOf[i]] += stream[i];
	return out;
}

describe("revealUnitMap", () => {
	it("steps through words, keeping punctuation on the word it touches", () => {
		expect(units("Hello, big   world!", "words")).toEqual([
			"Hello,",
			"big",
			"world!",
		]);
		expect(units('"Go" now', "words")).toEqual(['"Go"', "now"]);
	});

	it("runs a text's lines together, the way they wrap", () => {
		const map = revealUnitMap("one two\n\n  three ", "words");
		expect(map.stream).toBe("one twothree");
		expect(map.count).toBe(3);
	});

	it("counts letters without the spaces, and lines by the text's own breaks", () => {
		expect(units("ab c", "letters")).toEqual(["a", "b", "c"]);
		expect(units("first line\nsecond", "lines")).toEqual([
			"first line",
			"second",
		]);
	});

	it("finds words in text without spaces", () => {
		expect(units("我们今天去公园", "words").length).toBeGreaterThan(1);
	});

	it("keeps a lone mark as its own unit", () => {
		expect(units("wait - what", "words")).toEqual(["wait", "-", "what"]);
	});
});
