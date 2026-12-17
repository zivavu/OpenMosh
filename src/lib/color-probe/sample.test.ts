import { describe, expect, test } from "bun:test";
import { averageHex, pixelsUnder } from "./sample";

const box = { left: 100, top: 50, width: 200, height: 100 };

describe("pixelsUnder", () => {
	test("maps a point to the canvas pixels under it", () => {
		expect(pixelsUnder(box, 800, 400, 100, 50)).toEqual({
			x: 0,
			y: 0,
			w: 4,
			h: 4,
		});
		expect(pixelsUnder(box, 800, 400, 200, 100)).toEqual({
			x: 400,
			y: 200,
			w: 4,
			h: 4,
		});
	});

	test("keeps the rect inside the canvas at the far edge", () => {
		const at = pixelsUnder(box, 800, 400, 299.9, 149.9)!;
		expect(at.x + at.w).toBeLessThanOrEqual(800);
		expect(at.y + at.h).toBeLessThanOrEqual(400);
	});

	test("takes one pixel when the canvas is shown larger than it is", () => {
		expect(pixelsUnder(box, 50, 25, 150, 75)).toEqual({
			x: 12,
			y: 6,
			w: 1,
			h: 1,
		});
	});

	test("is null off the canvas or on an empty one", () => {
		expect(pixelsUnder(box, 800, 400, 99, 60)).toBeNull();
		expect(pixelsUnder(box, 800, 400, 300, 60)).toBeNull();
		expect(pixelsUnder(box, 0, 0, 150, 60)).toBeNull();
		expect(pixelsUnder({ ...box, width: 0 }, 800, 400, 150, 60)).toBeNull();
	});
});

describe("averageHex", () => {
	test("averages opaque pixels", () => {
		expect(averageHex([255, 0, 0, 255, 0, 0, 255, 255])).toBe("#800080");
	});

	test("weights by alpha, so clear pixels don't darken the result", () => {
		expect(averageHex([255, 255, 255, 255, 0, 0, 0, 0])).toBe("#ffffff");
	});

	test("is null where everything is clear", () => {
		expect(averageHex([10, 20, 30, 0])).toBeNull();
		expect(averageHex([])).toBeNull();
	});
});
