import { describe, expect, it } from "bun:test";
import {
	FADE_CURVE_OPTIONS,
	fadeCurveAt,
	normalizeFadeCurve,
} from "./fade-curve";

describe("fadeCurveAt", () => {
	it("runs every curve from 0 to 1, rising all the way", () => {
		for (const { value } of FADE_CURVE_OPTIONS) {
			expect(fadeCurveAt(value, 0)).toBe(0);
			expect(fadeCurveAt(value, 1)).toBeCloseTo(1, 9);
			let last = 0;
			for (let i = 1; i <= 20; i++) {
				const w = fadeCurveAt(value, i / 20);
				expect(w).toBeGreaterThan(last);
				last = w;
			}
		}
	});

	it("bends each way from linear", () => {
		expect(fadeCurveAt(undefined, 0.25)).toBe(0.25);
		expect(fadeCurveAt("smooth", 0.5)).toBe(0.5);
		expect(fadeCurveAt("smooth", 0.25)).toBeLessThan(0.25);
		expect(fadeCurveAt("fast", 0.5)).toBeGreaterThan(0.5);
		expect(fadeCurveAt("slow", 0.5)).toBeLessThan(0.5);
	});

	it("clamps outside the ramp", () => {
		expect(fadeCurveAt("fast", -1)).toBe(0);
		expect(fadeCurveAt("slow", 2)).toBe(1);
	});
});

describe("normalizeFadeCurve", () => {
	it("keeps known bends and drops linear and junk", () => {
		expect(normalizeFadeCurve("smooth")).toBe("smooth");
		expect(normalizeFadeCurve("linear")).toBeUndefined();
		expect(normalizeFadeCurve("wobbly")).toBeUndefined();
		expect(normalizeFadeCurve(3)).toBeUndefined();
	});
});
