/** Cycles: a slider running a repeating wave on the project's beat grid. Its value is
 * read off timeline time alone, so preview, scrubbing and export always agree. */

import { randomSeed } from "../rng";
import type { RangeParam } from "./types";

export const CYCLE_SHAPES = [
	"sine",
	"triangle",
	"ramp",
	"square",
	"random",
	"hit",
	"build",
	"drift",
	"glitch",
] as const;

export type CycleShape = (typeof CYCLE_SHAPES)[number];

/** Beats one wave lasts: eight to a beat up to one every 16 bars. Powers of two, so every
 * wave starts over together on the longest one's first beat. */
export const CYCLE_BEATS = [
	1 / 8,
	1 / 4,
	1 / 2,
	1,
	2,
	4,
	8,
	16,
	32,
	64,
] as const;

/** What a new cycle starts on: one wave a bar. */
const DEFAULT_WAVE_BEATS = 4;

/** How far into its wave a slider starts. */
export const CYCLE_OFFSETS = [0, 0.25, 0.5, 0.75] as const;

/** The tempo a cycle runs at while the project has none. */
export const DEFAULT_CYCLE_BPM = 120;

const BEATS_PER_BAR = 4;

export interface CycleLink {
	shape: CycleShape;
	/** The values the wave's bottom and top land on. */
	min: number;
	max: number;
	inverted?: boolean;
	/** Beats one wave lasts, one of CYCLE_BEATS. */
	beats: number;
	/** Fraction of a wave it runs ahead, one of CYCLE_OFFSETS. */
	offset: number;
	/** Picks the random shapes' values, so a copied chain runs the same pattern. */
	seed: number;
}

export interface CycleClock {
	/** 0 runs at DEFAULT_CYCLE_BPM. */
	bpm: number;
	/** Seconds to the first beat. */
	beatOffset: number;
}

export const DEFAULT_CYCLE_CLOCK: CycleClock = {
	bpm: 0,
	beatOffset: 0,
};

/** A wave length as the menu words it: "1/4 beat", "2 beats", "4 bars". */
export function waveLengthLabel(beats: number): string {
	if (beats < 1) return `1/${Math.round(1 / beats)} beat`;
	if (beats < BEATS_PER_BAR)
		return `${beats} ${beats === 1 ? "beat" : "beats"}`;
	const bars = beats / BEATS_PER_BAR;
	return `${bars} ${bars === 1 ? "bar" : "bars"}`;
}

/** How many waves have run by `time` (timeline seconds), the current one as a fraction. */
export function cyclePosition(
	link: Pick<CycleLink, "beats" | "offset">,
	time: number,
	clock: CycleClock,
): number {
	const bpm = clock.bpm > 0 ? clock.bpm : DEFAULT_CYCLE_BPM;
	const beats = ((time - clock.beatOffset) * bpm) / 60;
	return beats / link.beats + link.offset;
}

/** A repeatable 0..1 value for wave `n`. */
function noise(seed: number, n: number, salt = 0): number {
	let h = Math.imul((n | 0) ^ salt, 0x27d4eb2d) ^ (seed | 0);
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const GLITCH_SLOTS = 4;
const GLITCH_CHANCE = 0.3;
const GLITCH_SALT = 0x5bd1e995;

/** The wave's height, 0..1, `x` waves in. */
export function shapeLevel(shape: CycleShape, x: number, seed: number): number {
	const n = Math.floor(x);
	const p = x - n;
	switch (shape) {
		case "sine":
			return 0.5 - 0.5 * Math.cos(2 * Math.PI * p);
		case "triangle":
			return p < 0.5 ? 2 * p : 2 - 2 * p;
		case "ramp":
			return p;
		case "square":
			return p < 0.5 ? 1 : 0;
		case "random":
			return noise(seed, n);
		case "hit":
			return (1 - p) ** 4;
		case "build":
			return p ** 3;
		case "drift": {
			const k = p * p * (3 - 2 * p);
			const a = noise(seed, n);
			return a + (noise(seed, n + 1) - a) * k;
		}
		case "glitch": {
			const at = p * GLITCH_SLOTS;
			const slot = Math.floor(at);
			const i = n * GLITCH_SLOTS + slot;
			if (at - slot >= 0.5 || noise(seed, i, GLITCH_SALT) >= GLITCH_CHANCE)
				return 0;
			return 0.4 + 0.6 * noise(seed, i);
		}
	}
}

function onStep(param: RangeParam, v: number): number {
	const clamped = Math.max(param.min, Math.min(param.max, v));
	if (!(param.step > 0)) return clamped;
	const snapped =
		Math.round((clamped - param.min) / param.step) * param.step + param.min;
	return Math.max(param.min, Math.min(param.max, snapped));
}

/** What a cycled slider reads at `time` seconds on the timeline. */
export function cycleValueAt(
	link: CycleLink,
	param: RangeParam,
	time: number,
	clock: CycleClock,
): number {
	let level = shapeLevel(
		link.shape,
		cyclePosition(link, time, clock),
		link.seed,
	);
	if (link.inverted) level = 1 - level;
	return onStep(param, link.min + level * (link.max - link.min));
}

/** A fresh cycle over the slider's whole range. */
export function newCycleLink(param: RangeParam): CycleLink {
	return {
		shape: "sine",
		min: param.min,
		max: param.max,
		beats: DEFAULT_WAVE_BEATS,
		offset: 0,
		seed: randomSeed(),
	};
}

function isShape(v: unknown): v is CycleShape {
	return (CYCLE_SHAPES as readonly unknown[]).includes(v);
}

/** A saved cycle read back inside the slider's range, or null when it can't be. */
export function normalizeCycleLink(
	raw: unknown,
	param: RangeParam,
): CycleLink | null {
	if (!raw || typeof raw !== "object") return null;
	const r = raw as Record<string, unknown>;
	if (!isShape(r.shape)) return null;
	const clamp = (v: unknown, fallback: number) =>
		typeof v === "number" && Number.isFinite(v)
			? Math.min(param.max, Math.max(param.min, v))
			: fallback;
	const beats = (CYCLE_BEATS as readonly unknown[]).includes(r.beats)
		? (r.beats as number)
		: legacyWaveBeats(r.rate, 1);
	const offset =
		typeof r.offset === "number" && r.offset >= 0 && r.offset < 1
			? r.offset
			: 0;
	const seed =
		typeof r.seed === "number" && Number.isFinite(r.seed) ? r.seed >>> 0 : 0;
	return {
		shape: r.shape,
		min: clamp(r.min, param.min),
		max: clamp(r.max, param.max),
		...(r.inverted === true && { inverted: true }),
		beats,
		offset,
		seed,
	};
}

/** A wave's beats from a timeline saved at v6, which counted waves (`rate`) per project
 * cycle of `bars`. Held to CYCLE_BEATS; one bar for what can't be read. */
export function legacyWaveBeats(rate: unknown, bars: number): number {
	if (typeof rate !== "number" || !(rate > 0)) return DEFAULT_WAVE_BEATS;
	const beats = 2 ** Math.round(Math.log2((bars * BEATS_PER_BAR) / rate));
	return Math.min(CYCLE_BEATS.at(-1)!, Math.max(CYCLE_BEATS[0], beats));
}
