import { describe, expect, it } from "bun:test";
import type { GlRenderer } from "../gl/renderer";
import { SlideshowFrameDriver, slideIndexAtTime } from "./frame-driver";
import type { SlideshowConfig, SlideshowSlide } from "./types";

function slide(id: string, kind: "image" | "video"): SlideshowSlide {
	return {
		id,
		kind,
		objectUrl: "",
		thumbUrl: null,
	} as unknown as SlideshowSlide;
}

const config = {
	bpm: 60,
	beatOffset: 0,
	subdivision: 1,
	moshMode: "consistent",
	moshMin: 0,
	moshMax: 0,
	smoothSpeed: 1,
	moshAudioLink: false,
	moshAudioLinkStrength: 0,
	segments: [],
	text: { enabled: false, lanes: [] },
} as unknown as SlideshowConfig;

function run(blankMissing: boolean) {
	const calls: string[] = [];
	const renderer = {
		updateSourceImage: () => calls.push("image"),
		updateSourceFrame: () => calls.push("frame"),
		clearSource: () => calls.push("clear"),
	} as unknown as GlRenderer;
	const slides = [
		slide("a", "image"),
		slide("b", "video"),
		slide("c", "image"),
	];
	const driver = new SlideshowFrameDriver({
		getConfig: () => config,
		getSlides: () => slides,
		baseEffects: [],
		getMoshOptions: () => ({}) as never,
		getRenderer: () => renderer,
		sources: {
			getImage: (s) => (s.id === "a" ? ({} as never) : undefined),
			getSampler: () => undefined,
		},
		blankMissing,
	});
	for (const t of [0.5, 1.5, 2.5]) driver.advance(t);
	return calls;
}

describe("SlideshowFrameDriver", () => {
	it("blanks slides an export couldn't read", () => {
		expect(run(true)).toEqual(["image", "clear", "clear"]);
	});

	it("holds the last picture while the preview is still loading", () => {
		expect(run(false)).toEqual(["image"]);
	});
});

describe("slideIndexAtTime", () => {
	it("cycles slides on each beat and returns -1 when empty", () => {
		expect(slideIndexAtTime(0, config, 0)).toBe(-1);
		expect(slideIndexAtTime(0.2, config, 3)).toBe(0);
		expect(slideIndexAtTime(1.2, config, 3)).toBe(1);
		expect(slideIndexAtTime(2.2, config, 3)).toBe(2);
		expect(slideIndexAtTime(3.2, config, 3)).toBe(0);
	});

	it("holds the slide from just before a stop segment", () => {
		const withHold: SlideshowConfig = {
			...config,
			segments: [{ id: "h", startTime: 2, endTime: 5, subdivision: 0 }],
		};
		// Beats 0 (0..1) and 1 (1..2) ran before the stop at t=2, so slide 1 holds.
		expect(slideIndexAtTime(3.5, withHold, 3)).toBe(1);
	});

	it("falls back to slide 0 when a stop covers the start", () => {
		const startsHeld: SlideshowConfig = {
			...config,
			segments: [{ id: "h", startTime: 0, endTime: 3, subdivision: 0 }],
		};
		expect(slideIndexAtTime(1.5, startsHeld, 3)).toBe(0);
	});
});
