import { describe, expect, it } from "bun:test";
import {
	CYCLE_BEATS,
	CYCLE_SHAPES,
	cyclePosition,
	cycleValueAt,
	legacyWaveBeats,
	normalizeCycleLink,
	shapeLevel,
	waveLengthLabel,
	type CycleClock,
	type CycleLink,
} from "./cycle";
import type { RangeParam } from "./types";

const PARAM: RangeParam = {
	key: "amount",
	label: "Amount",
	type: "range",
	min: 0,
	max: 10,
	step: 0.5,
	defaultValue: 5,
};

/** 120 BPM: a one-bar wave every two seconds. */
const CLOCK: CycleClock = { bpm: 120, beatOffset: 0 };

function link(patch: Partial<CycleLink> = {}): CycleLink {
	return {
		shape: "sine",
		min: 0,
		max: 10,
		beats: 4,
		offset: 0,
		seed: 7,
		...patch,
	};
}

describe("shapeLevel", () => {
	it("starts every smooth wave at the bottom and peaks halfway", () => {
		for (const shape of ["sine", "triangle"] as const) {
			expect(shapeLevel(shape, 0, 0)).toBeCloseTo(0);
			expect(shapeLevel(shape, 0.5, 0)).toBeCloseTo(1);
			expect(shapeLevel(shape, 1, 0)).toBeCloseTo(0);
		}
	});

	it("holds a square high for the first half", () => {
		expect(shapeLevel("square", 0.1, 0)).toBe(1);
		expect(shapeLevel("square", 0.6, 0)).toBe(0);
	});

	it("hits on the wave's start and falls away to nothing", () => {
		expect(shapeLevel("hit", 0, 0)).toBe(1);
		expect(shapeLevel("hit", 0.25, 0)).toBeLessThan(0.5);
		expect(shapeLevel("hit", 0.999, 0)).toBeCloseTo(0);
	});

	it("builds slower than a ramp, then drops on the next wave", () => {
		expect(shapeLevel("build", 0.5, 0)).toBeLessThan(
			shapeLevel("ramp", 0.5, 0),
		);
		expect(shapeLevel("build", 0.999, 0)).toBeCloseTo(1, 2);
		expect(shapeLevel("build", 1, 0)).toBe(0);
	});

	it("holds one random value through a wave, the same every time", () => {
		const a = shapeLevel("random", 3.1, 42);
		expect(shapeLevel("random", 3.9, 42)).toBe(a);
		expect(shapeLevel("random", 3.5, 42)).toBe(a);
		const waves = [0, 1, 2, 3, 4, 5].map((n) => shapeLevel("random", n, 42));
		expect(new Set(waves).size).toBeGreaterThan(1);
	});

	it("drifts without a jump where one wave meets the next", () => {
		const before = shapeLevel("drift", 2 - 1e-6, 9);
		const after = shapeLevel("drift", 2, 9);
		expect(after).toBeCloseTo(before, 4);
	});

	it("rests a glitch between bursts and never bursts past the top", () => {
		let bursts = 0;
		for (let i = 0; i < 400; i++) {
			const x = i / 40;
			const level = shapeLevel("glitch", x, 3);
			expect(level).toBeGreaterThanOrEqual(0);
			expect(level).toBeLessThanOrEqual(1);
			// Each burst lasts the first half of its slot.
			const inSlot = (x * 4) % 1;
			if (inSlot >= 0.5) expect(level).toBe(0);
			if (level > 0) bursts++;
		}
		expect(bursts).toBeGreaterThan(0);
	});

	it("stays inside 0..1 for every shape, before the timeline starts too", () => {
		for (const shape of CYCLE_SHAPES)
			for (let x = -3; x < 3; x += 0.07) {
				const level = shapeLevel(shape, x, 5);
				expect(level).toBeGreaterThanOrEqual(0);
				expect(level).toBeLessThanOrEqual(1 + 1e-9);
			}
	});
});

describe("cyclePosition", () => {
	it("counts waves from the first beat", () => {
		expect(cyclePosition(link(), 1, CLOCK)).toBeCloseTo(0.5);
		expect(
			cyclePosition(link(), 1.5, { ...CLOCK, beatOffset: 0.5 }),
		).toBeCloseTo(0.5);
	});

	it("runs at 120 BPM while the project has no tempo", () => {
		expect(cyclePosition(link(), 1, { ...CLOCK, bpm: 0 })).toBeCloseTo(0.5);
	});

	it("fits more short waves than long ones", () => {
		expect(cyclePosition(link({ beats: 1 }), 1, CLOCK)).toBeCloseTo(2);
		expect(cyclePosition(link({ beats: 8 }), 1, CLOCK)).toBeCloseTo(0.25);
	});

	it("starts an offset slider part of the way into its wave", () => {
		expect(cyclePosition(link({ offset: 0.25 }), 0, CLOCK)).toBeCloseTo(0.25);
	});
});

describe("waveLengthLabel", () => {
	it("words a wave in beats under a bar and in bars from one up", () => {
		expect(waveLengthLabel(1 / 8)).toBe("1/8 beat");
		expect(waveLengthLabel(1)).toBe("1 beat");
		expect(waveLengthLabel(2)).toBe("2 beats");
		expect(waveLengthLabel(4)).toBe("1 bar");
		expect(waveLengthLabel(64)).toBe("16 bars");
	});
});

describe("cycleValueAt", () => {
	it("maps the wave into the cycle's range, on the slider's step", () => {
		const l = link({ min: 2, max: 8 });
		expect(cycleValueAt(l, PARAM, 0, CLOCK)).toBe(2);
		expect(cycleValueAt(l, PARAM, 1, CLOCK)).toBe(8);
		const between = cycleValueAt(l, PARAM, 0.4, CLOCK);
		expect(between % 0.5).toBe(0);
	});

	it("turns the wave upside down when inverted", () => {
		const l = link({ min: 2, max: 8, inverted: true });
		expect(cycleValueAt(l, PARAM, 0, CLOCK)).toBe(8);
		expect(cycleValueAt(l, PARAM, 1, CLOCK)).toBe(2);
	});

	it("starts every wave length over together on the longest one's first beat", () => {
		for (const beats of CYCLE_BEATS)
			expect(
				cycleValueAt(link({ shape: "hit", beats }), PARAM, 32, CLOCK),
			).toBe(10);
	});
});

describe("normalizeCycleLink", () => {
	it("reads a saved cycle back as it was", () => {
		const saved = link({
			shape: "glitch",
			beats: 2,
			offset: 0.5,
			inverted: true,
		});
		expect(normalizeCycleLink(saved, PARAM)).toEqual(saved);
	});

	it("drops a cycle with a shape it doesn't know", () => {
		expect(normalizeCycleLink({ ...link(), shape: "saw" }, PARAM)).toBeNull();
		expect(normalizeCycleLink("sine", PARAM)).toBeNull();
	});

	it("holds a damaged cycle to the slider and the grid", () => {
		const read = normalizeCycleLink(
			{ ...link(), min: -5, max: Infinity, beats: 3, offset: 2, seed: "x" },
			PARAM,
		)!;
		expect(read).toMatchObject({
			min: 0,
			max: 10,
			beats: 4,
			offset: 0,
			seed: 0,
		});
	});

	it("reads a cycle saved as waves per one-bar cycle in beats", () => {
		const { beats: _, ...old } = link();
		expect(normalizeCycleLink({ ...old, rate: 2 }, PARAM)?.beats).toBe(2);
	});
});

describe("legacyWaveBeats", () => {
	it("turns waves per project cycle into beats, held to the lengths on offer", () => {
		expect(legacyWaveBeats(0.5, 2)).toBe(16);
		expect(legacyWaveBeats(4, 2)).toBe(2);
		expect(legacyWaveBeats(0.25, 8)).toBe(64);
		expect(legacyWaveBeats(256, 1)).toBe(1 / 8);
		expect(legacyWaveBeats("x", 1)).toBe(4);
	});
});
