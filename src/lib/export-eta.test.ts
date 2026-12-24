import { describe, expect, test } from "bun:test";
import { ExportClock, formatClock } from "./export-eta";

describe("ExportClock", () => {
	test("waits out the setup and the first frames", () => {
		const clock = new ExportClock(0);
		clock.report(0.1, 2000);
		expect(clock.remaining(2000)).toBeNull();
		clock.report(0.15, 3000);
		expect(clock.remaining(3000)).toBeNull();
		clock.report(0.16, 3500);
		expect(clock.remaining(3500)).toBeNull();
	});

	test("projects the frame rate so far over what's left", () => {
		const clock = new ExportClock(0);
		clock.report(0.15, 3000);
		// 0.15 → 0.32 in 10 s: 0.68 left at that pace is 40 s.
		clock.report(0.32, 13000);
		expect(clock.remaining(13000)).toBeCloseTo(40, 5);
		expect(clock.elapsed(13000)).toBe(13);
	});

	test("counts down while waiting for the next frame", () => {
		const clock = new ExportClock(0);
		clock.report(0.15, 3000);
		clock.report(0.32, 13000);
		clock.remaining(13000);
		expect(clock.remaining(15000)).toBeCloseTo(38, 5);
	});

	test("eases onto a changed estimate", () => {
		const clock = new ExportClock(0);
		clock.report(0.15, 3000);
		clock.report(0.32, 13000);
		clock.remaining(13000);
		// Half a second of frames at half the pace moves the estimate up by over a second.
		clock.report(0.32425, 13500);
		const target = (0.67575 * 10.5) / 0.17425;
		expect(target).toBeGreaterThan(40.5);
		const shown = clock.remaining(13500)!;
		expect(shown).toBeGreaterThan(39.5);
		expect(shown).toBeLessThan(40);
	});
});

describe("formatClock", () => {
	test("reads as minutes and seconds, hours when there are some", () => {
		expect(formatClock(42)).toBe("0:42");
		expect(formatClock(725)).toBe("12:05");
		expect(formatClock(3725)).toBe("1:02:05");
	});
});
