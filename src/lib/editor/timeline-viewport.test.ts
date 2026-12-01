import { describe, expect, test } from "bun:test";
import {
	framedView,
	wheelGesture,
	wheelZoomNotches,
} from "./timeline-viewport.svelte";

const wheel = (over: Partial<Parameters<typeof wheelGesture>[0]> = {}) => ({
	shiftKey: false,
	ctrlKey: false,
	metaKey: false,
	deltaX: 0,
	deltaY: 100,
	...over,
});

describe("wheelGesture", () => {
	test("a plain wheel scrolls lanes that take it and zooms everything else", () => {
		expect(wheelGesture(wheel(), true)).toBe("scroll");
		expect(wheelGesture(wheel(), false)).toBe("zoom");
	});

	test("Ctrl, Cmd and a pinch zoom over lanes too", () => {
		expect(wheelGesture(wheel({ ctrlKey: true }), true)).toBe("zoom");
		expect(wheelGesture(wheel({ metaKey: true }), true)).toBe("zoom");
	});

	test("Shift and a sideways swipe pan", () => {
		expect(wheelGesture(wheel({ shiftKey: true }), true)).toBe("pan");
		expect(
			wheelGesture(wheel({ shiftKey: true, deltaX: 100, deltaY: 0 }), true),
		).toBe("pan");
		expect(wheelGesture(wheel({ deltaX: 50, deltaY: 10 }), true)).toBe("pan");
	});
});

describe("wheelZoomNotches", () => {
	test("a mouse wheel click is one notch, either way", () => {
		expect(wheelZoomNotches(120, 0)).toBe(1);
		expect(wheelZoomNotches(-120, 0)).toBe(-1);
	});

	test("a pinch's small deltas zoom in proportion", () => {
		expect(wheelZoomNotches(4, 0)).toBeCloseTo(0.1);
	});

	test("line and page deltas are one notch", () => {
		expect(wheelZoomNotches(3, 1)).toBe(1);
		expect(wheelZoomNotches(-1, 2)).toBe(-1);
	});
});

describe("framedView", () => {
	test("frames the range with a little room either side", () => {
		const v = framedView(10, 20, 100);
		expect(v.start).toBeCloseTo(9.4, 5);
		expect(v.end).toBeCloseTo(20.6, 5);
	});

	test("stays inside the track", () => {
		expect(framedView(0, 10, 100).start).toBe(0);
		const v = framedView(95, 100, 100);
		expect(v.end).toBe(100);
		expect(v.start).toBeCloseTo(94.4, 5);
	});

	test("a tiny clip still gets the closest zoom, not less", () => {
		const v = framedView(5, 5.01, 100);
		expect(v.end - v.start).toBeCloseTo(0.5, 5);
	});

	test("a range as long as the track shows the whole of it", () => {
		expect(framedView(0, 100, 100)).toEqual({ start: 0, end: 100 });
	});
});
