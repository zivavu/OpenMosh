import { describe, expect, it } from "bun:test";
import {
	DEFAULT_TEXT_REVEAL,
	normalizeTextReveal,
	revealAlphas,
	type TextReveal,
} from "./reveal";

const words = (patch: Partial<TextReveal> = {}): TextReveal => ({
	...DEFAULT_TEXT_REVEAL,
	unit: "words",
	...patch,
});

/** A clip from 2 s to 6 s, read at `time`. */
const at = (time: number, beat: number | null = null, bpm = 0) => ({
	start: 2,
	end: 6,
	time,
	beat,
	bpm,
});

describe("revealAlphas across the clip", () => {
	it("brings each word in over its share of the span", () => {
		// Four words over half of a 4 s clip: one each half second.
		const reveal = words({ span: 0.5, fade: false });
		expect(revealAlphas(reveal, "one two three four", at(2))).toEqual([
			1, 0, 0, 0,
		]);
		expect(revealAlphas(reveal, "one two three four", at(3.1))).toEqual([
			1, 1, 1, 0,
		]);
		expect(revealAlphas(reveal, "one two three four", at(4))).toBeNull();
	});

	it("fades a word in over its step", () => {
		const alphas = revealAlphas(words({ span: 0.5 }), "a b c d", at(2.25))!;
		expect(alphas[0]).toBeCloseTo(0.5);
		expect(alphas.slice(1)).toEqual([0, 0, 0]);
	});

	it("is null when off, or for a clip with nothing to show", () => {
		expect(revealAlphas(undefined, "a b", at(2))).toBeNull();
		expect(revealAlphas(DEFAULT_TEXT_REVEAL, "a b", at(2))).toBeNull();
		expect(revealAlphas(words(), "   ", at(2))).toBeNull();
	});
});

describe("revealAlphas on the beat", () => {
	// 120 BPM: a beat every half second, beat 0 at 0 s.
	const beatAt = (t: number) => at(t, t * 2, 120);

	it("brings the first word in with the clip and the rest on beat lines", () => {
		const reveal = words({ pace: "beat", fade: false });
		const text = "one two three";
		// The clip starts on a beat line, so the next word waits for the next one.
		expect(revealAlphas(reveal, text, beatAt(2.2))).toEqual([1, 0, 0]);
		expect(revealAlphas(reveal, text, beatAt(2.5))).toEqual([1, 1, 0]);
		expect(revealAlphas(reveal, text, beatAt(3))).toBeNull();
	});

	it("lands on the grid when the clip starts between beats", () => {
		const reveal = words({ pace: "beat", fade: false });
		const clock = (t: number) => ({ ...beatAt(t), start: 2.3 });
		expect(revealAlphas(reveal, "a b", clock(2.45))).toEqual([1, 0]);
		expect(revealAlphas(reveal, "a b", clock(2.5))).toBeNull();
	});

	it("spreads across the clip with no tempo", () => {
		const reveal = words({ pace: "beat", fade: false, span: 1 });
		expect(revealAlphas(reveal, "a b", at(4.1))).toBeNull();
		expect(revealAlphas(reveal, "a b", at(3.9))).toEqual([1, 0]);
	});
});

describe("normalizeTextReveal", () => {
	it("fills gaps and holds values to what the panel offers", () => {
		expect(
			normalizeTextReveal({
				unit: "letters",
				span: 9,
				everyBeats: 3,
				ghost: -1,
			}),
		).toEqual({ ...DEFAULT_TEXT_REVEAL, unit: "letters", span: 1, ghost: 0 });
		expect(
			normalizeTextReveal({ unit: "nope", pace: "beat", fade: false }),
		).toEqual({ ...DEFAULT_TEXT_REVEAL, pace: "beat", fade: false });
		expect(normalizeTextReveal(5)).toBeUndefined();
	});
});
