import { describe, expect, test } from "bun:test";
import { nextEditPoint } from "./edit-points";

describe("nextEditPoint", () => {
	const points = [0, 4, 2, 9, 4];

	test("steps to the nearest point either side, in any order", () => {
		expect(nextEditPoint(points, 3, 1)).toBe(4);
		expect(nextEditPoint(points, 3, -1)).toBe(2);
	});

	test("moves off a point it's already on", () => {
		expect(nextEditPoint(points, 4, 1)).toBe(9);
		expect(nextEditPoint(points, 4.0004, -1)).toBe(2);
	});

	test("stops at the ends", () => {
		expect(nextEditPoint(points, 9, 1)).toBeNull();
		expect(nextEditPoint(points, 0, -1)).toBeNull();
	});
});
