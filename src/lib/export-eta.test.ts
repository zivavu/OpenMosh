import { describe, expect, test } from "bun:test";
import { ExportClock, formatClock } from "./export-eta";

describe("ExportClock", () => {
	test("waits out the setup and the first frames", () => {
		const clock = new ExportClock(0);
		expect(clock.remaining(0.1, 2000)).toBeNull();
		expect(clock.remaining(0.15, 3000)).toBeNull();
		expect(clock.remaining(0.16, 3500)).toBeNull();
	});

	test("projects the frame rate so far over what's left", () => {
		const clock = new ExportClock(0);
		clock.remaining(0.15, 3000);
		// 0.15 → 0.32 in 10 s: 0.68 left at that pace is 40 s.
		expect(clock.remaining(0.32, 13000)).toBeCloseTo(40, 5);
		expect(clock.elapsed(13000)).toBe(13);
	});
});

describe("formatClock", () => {
	test("reads as minutes and seconds, hours when there are some", () => {
		expect(formatClock(42)).toBe("0:42");
		expect(formatClock(725)).toBe("12:05");
		expect(formatClock(3725)).toBe("1:02:05");
	});
});
