/** Bringing a text clip in a word, a letter or a line at a time: across a share of the
 * clip, or one each beat. A lane setting, so a lyrics lane sets it once for every line. */

import { revealUnitMap, type RevealUnit } from "../text-overlay/reveal-units";

export interface TextReveal {
	unit: "off" | RevealUnit;
	/** "clip": spread over the first `span` of the clip; "beat": one on each beat line. */
	pace: "clip" | "beat";
	span: number;
	/** Beats between steps when paced on the beat. */
	everyBeats: number;
	/** Each unit fades in over its step; off, it appears at once. */
	fade: boolean;
	/** How much shows of what hasn't come in yet: 0 hides it, more dims it, like karaoke. */
	ghost: number;
}

export const DEFAULT_TEXT_REVEAL: TextReveal = {
	unit: "off",
	pace: "clip",
	span: 0.6,
	everyBeats: 1,
	fade: true,
	ghost: 0,
};

export const REVEAL_SPAN_MIN = 0.05;
export const REVEAL_BEAT_OPTIONS = [0.25, 0.5, 1, 2, 4];

const UNITS = new Set(["off", "words", "letters", "lines"]);

function clamp(v: number, lo: number, hi: number): number {
	return Math.min(hi, Math.max(lo, v));
}

export function normalizeTextReveal(raw: unknown): TextReveal | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const r = raw as Partial<TextReveal>;
	const unit = UNITS.has(r.unit as string)
		? (r.unit as TextReveal["unit"])
		: "off";
	const num = (v: unknown, fallback: number) =>
		typeof v === "number" && Number.isFinite(v) ? v : fallback;
	const every = num(r.everyBeats, DEFAULT_TEXT_REVEAL.everyBeats);
	return {
		unit,
		pace: r.pace === "beat" ? "beat" : "clip",
		span: clamp(num(r.span, DEFAULT_TEXT_REVEAL.span), REVEAL_SPAN_MIN, 1),
		everyBeats: REVEAL_BEAT_OPTIONS.includes(every)
			? every
			: DEFAULT_TEXT_REVEAL.everyBeats,
		fade: r.fade !== false,
		ghost: clamp(num(r.ghost, 0), 0, 1),
	};
}

/** Unit counts are asked for every frame; texts repeat from frame to frame. */
const counts = new Map<string, number>();
const COUNT_CACHE = 256;

export function revealCount(text: string, unit: RevealUnit): number {
	const key = `${unit}\u0000${text}`;
	let n = counts.get(key);
	if (n === undefined) {
		n = revealUnitMap(text, unit).count;
		if (counts.size >= COUNT_CACHE) counts.clear();
		counts.set(key, n);
	}
	return n;
}

export interface RevealClock {
	/** The clip's span on the timeline. */
	start: number;
	end: number;
	time: number;
	/** Beats elapsed at `time`; null with no tempo. */
	beat: number | null;
	bpm: number;
}

/** How far each unit has come in at `clock.time`, 0..1; null once all of it shows (or
 * the reveal is off), so a finished clip draws as plain text. */
export function revealAlphas(
	reveal: TextReveal | undefined,
	text: string,
	clock: RevealClock,
): number[] | null {
	if (!reveal || reveal.unit === "off") return null;
	const n = revealCount(text, reveal.unit);
	if (n === 0) return null;
	const { start, end, time, beat, bpm } = clock;
	const since = time - start;
	let startOf: (i: number) => number;
	let fadeSec: number;
	if (reveal.pace === "beat" && beat !== null && bpm > 0) {
		// The first unit comes in with the clip, each one after on the next beat line.
		const step = (reveal.everyBeats * 60) / bpm;
		const lineAtStart = Math.floor(
			(beat - (since * bpm) / 60) / reveal.everyBeats,
		);
		const lineTime = (k: number) =>
			since - (beat / reveal.everyBeats - k) * step;
		startOf = (i) => (i === 0 ? 0 : lineTime(lineAtStart + i));
		fadeSec = step / 2;
	} else {
		const slot = (Math.max(0, end - start) * reveal.span) / n;
		startOf = (i) => i * slot;
		fadeSec = slot;
	}
	const alphas = new Array<number>(n);
	let done = true;
	for (let i = 0; i < n; i++) {
		const into = since - startOf(i);
		const a = reveal.fade
			? fadeSec > 0
				? clamp(into / fadeSec, 0, 1)
				: into >= 0
					? 1
					: 0
			: into >= 0
				? 1
				: 0;
		alphas[i] = a;
		if (a < 1) done = false;
	}
	return done ? null : alphas;
}
