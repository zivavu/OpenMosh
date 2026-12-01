import { describe, expect, test } from "bun:test";
import { clipDragReadout, readoutTime } from "./drag-readout";

describe("readoutTime", () => {
	test("reads to the hundredth", () => {
		expect(readoutTime(62.4)).toBe("1:02.40");
		expect(readoutTime(0.07)).toBe("0:00.07");
		expect(readoutTime(-1)).toBe("0:00.00");
	});
});

describe("clipDragReadout", () => {
	const clip = { start: 2, end: 5 };

	test("a move or a start trim reads from the start, an end trim from the end", () => {
		expect(clipDragReadout("move", clip, 0)).toBe("0:02.00 · 3.00 s");
		expect(clipDragReadout("start", clip, 0)).toBe("0:02.00 · 3.00 s");
		expect(clipDragReadout("end", clip, 0)).toBe("0:05.00 · 3.00 s");
	});

	test("adds the length in beats with a tempo", () => {
		expect(clipDragReadout("move", clip, 120)).toBe(
			"0:02.00 · 3.00 s · 6 beats",
		);
		expect(clipDragReadout("end", { start: 0, end: 0.5 }, 120)).toBe(
			"0:00.50 · 0.50 s · 1 beat",
		);
	});

	test("a shared edge reads where it sits", () => {
		expect(clipDragReadout("boundary", clip, 120)).toBe("0:05.00");
	});
});
