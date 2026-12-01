import { describe, expect, test } from "bun:test";
import {
	MAX_BPM,
	nudgedBeatOffset,
	scaledBpm,
	tappedBeatOffset,
	tappedBpm,
} from "./tap-tempo";

describe("tappedBpm", () => {
	test("needs two taps", () => {
		expect(tappedBpm([])).toBeNull();
		expect(tappedBpm([100])).toBeNull();
	});

	test("averages the gaps, to half a beat", () => {
		expect(tappedBpm([0, 500, 1000, 1500])).toBe(120);
		expect(tappedBpm([0, 490, 1010, 1500])).toBe(120);
	});

	test("stays in range", () => {
		expect(tappedBpm([0, 10])).toBe(MAX_BPM);
	});
});

describe("tappedBeatOffset", () => {
	test("finds where in the beat the taps land", () => {
		// 120 BPM: a beat every 0.5 s, the taps 0.1 s into each.
		expect(tappedBeatOffset([2.1, 2.6, 3.1], 120)).toBeCloseTo(0.1, 3);
	});

	test("taps either side of the beat average onto it, not half a beat off", () => {
		expect(tappedBeatOffset([1.98, 2.52, 3.0], 120)).toBeCloseTo(0, 2);
	});

	test("needs a tempo and a tap", () => {
		expect(tappedBeatOffset([], 120)).toBeNull();
		expect(tappedBeatOffset([1], 0)).toBeNull();
	});
});

describe("scaledBpm", () => {
	test("halves and doubles", () => {
		expect(scaledBpm(174, 0.5)).toBe(87);
		expect(scaledBpm(87, 2)).toBe(174);
		expect(scaledBpm(250, 2)).toBe(MAX_BPM);
	});
});

describe("nudgedBeatOffset", () => {
	test("moves the beat and wraps inside it", () => {
		expect(nudgedBeatOffset(0.2, 0.01, 120)).toBe(0.21);
		expect(nudgedBeatOffset(0, -0.01, 120)).toBe(0.49);
		expect(nudgedBeatOffset(0.495, 0.01, 120)).toBe(0.005);
	});
});
