import { describe, expect, it } from "bun:test";
import {
	movedBox,
	overlayTextSignature,
	wrapText,
	type CanvasTextStyle,
} from "./draw";

/** Every character one unit wide. */
const width = (s: string) => [...s].length;

describe("wrapText", () => {
	it("breaks between words", () => {
		expect(wrapText("one two three", 8, width)).toEqual(["one two", "three"]);
	});

	it("keeps explicit line breaks and drops blank lines", () => {
		expect(wrapText("a\n\nb  c", 10, width)).toEqual(["a", "b c"]);
	});

	it("wraps Chinese, which has no spaces", () => {
		const lines = wrapText("我们今天去公园散步然后回家吃饭", 6, width);
		expect(lines.length).toBeGreaterThan(1);
		expect(lines.every((l) => width(l) <= 6)).toBe(true);
		expect(lines.join("")).toBe("我们今天去公园散步然后回家吃饭");
	});

	it("breaks a word too long for any line", () => {
		const lines = wrapText("see https://example.com/a/long/path", 10, width);
		expect(lines.every((l) => width(l) <= 10)).toBe(true);
		expect(lines.join("").replace(/ /g, "")).toBe(
			"seehttps://example.com/a/long/path",
		);
	});
});

const STYLE: CanvasTextStyle = {
	x: 0.5,
	y: 0.5,
	size: 0.1,
	fontFamily: "sans-serif",
	align: "center",
	color: "#fff",
	outline: false,
	outlineColor: "#000",
	outlineWidth: 0,
};

describe("a text move", () => {
	it("redraws the text only when it moves by a pixel or more", () => {
		const sig = (move?: CanvasTextStyle["move"]) =>
			overlayTextSignature("hi", { ...STYLE, move }, 1000, 500, 0);
		const still = { dx: 0, dy: 0, scale: 1, rotation: 0 };
		expect(sig(still)).toBe(sig());
		expect(sig({ ...still, dx: 0.0001 })).toBe(sig());
		expect(sig({ ...still, dx: 0.01 })).not.toBe(sig());
		expect(sig({ ...still, rotation: 5 })).not.toBe(sig());
	});

	it("moves, scales and turns the box around its middle", () => {
		const box = { x: 100, y: 50, w: 200, h: 100 };
		expect(
			movedBox(box, { dx: 0.1, dy: 0.2, scale: 2, rotation: 0 }, 1000, 500),
		).toEqual({ x: 100, y: 100, w: 400, h: 200 });
		const turned = movedBox(
			box,
			{ dx: 0, dy: 0, scale: 1, rotation: 90 },
			1000,
			500,
		);
		expect(turned.w).toBeCloseTo(100);
		expect(turned.h).toBeCloseTo(200);
		expect(turned.x + turned.w / 2).toBeCloseTo(200);
		expect(turned.y + turned.h / 2).toBeCloseTo(100);
	});
});
