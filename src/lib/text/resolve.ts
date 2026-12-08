import { chainAtKeyTime } from "../effects/param-keys";
import { chainClipEffectsAt } from "../editor/chain-clip";
import type { MoshOptions } from "../editor/mosh";
import type { EffectInstance } from "../effects/types";
import {
	clipAt,
	replaceClipIn,
	updateClipsIn,
	updateLaneIn,
} from "../timeline/clips";
import type { TextMove, TextRevealing } from "../text-overlay/draw";
import { isStillMotion, textMotionOf } from "./motion";
import { revealAlphas } from "./reveal";
import {
	createTextTimeline,
	textClipPosition,
	textClipWeight,
	type TextClip,
	type TextLane,
	type TextStyle,
	type TextTimeline,
} from "./types";

// Clip geometry is lane-shape agnostic and shared with the sequence fx lanes;
// re-exported so the text timeline imports it from one place.
export {
	addClip,
	clipAt,
	clipRange,
	freeRangeAt,
	moveClip,
	moveClips,
	removeClip,
	resizeBoundary,
	resizeClip,
	sortClips,
} from "../timeline/clips";

export interface ResolvedTextLayer {
	/** Stable across frames: keys the renderer's texture and feedback caches. */
	key: string;
	laneId: string;
	clipId: string;
	/** Order among all layers, text and media alike. Higher sits on top. */
	z: number;
	text: string;
	style: ResolvedTextStyle;
	effects: EffectInstance[];
}

/** A lane's style as one clip draws it at one moment. */
export type ResolvedTextStyle = TextStyle & {
	move?: TextMove;
	revealing?: TextRevealing;
};

export type TextChainSource = (
	clip: TextClip,
	time: number,
) => EffectInstance[];

/** Clip to chain resolver, one per preview and one per export; same rules as
 * createMediaChainSource. Static clips hand back their own chain; interval
 * clips roll per tick through a cache keyed by seed and mosh options. `clone`
 * serves static chains as deep copies, so export writes don't touch the clips. */
export function createTextChainSource(
	getMoshOptions: () => MoshOptions,
	{ clone = false } = {},
): TextChainSource {
	const cache = new Map<string, EffectInstance[]>();
	return (clip, time) =>
		chainClipEffectsAt(clip, time, cache, clone, getMoshOptions);
}

function hash(seed: string, n: number): number {
	let h = 2166136261 ^ n;
	for (let i = 0; i < seed.length; i++) {
		h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
	}
	return Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
}

/** A seeded order of `n` items for one round of a shuffle. */
function shuffledRound(n: number, seed: string, round: number): number[] {
	const order = Array.from({ length: n }, (_, i) => i);
	for (let i = n - 1; i > 0; i--) {
		const j = hash(seed, round * 131 + i) % (i + 1);
		[order[i], order[j]] = [order[j], order[i]];
	}
	return order;
}

/** The font a lane draws in at `beat`, beats since the grid's zero. A shuffle deals
 * every font once per round and never repeats across a round's seam. */
export function fontAtBeat(
	style: TextStyle,
	beat: number | null | undefined,
	seed: string,
): string {
	const cycle = style.fontCycle;
	const n = cycle?.fonts.length ?? 0;
	if (!cycle?.enabled || n === 0 || beat == null) return style.fontFamily;
	const step = Math.floor(beat / cycle.everyBeats);
	const at = ((step % n) + n) % n;
	// Two fonts can only alternate without repeating.
	if (cycle.order === "cycle" || n <= 2) return cycle.fonts[at];
	const round = Math.floor(step / n);
	const order = shuffledRound(n, seed, round);
	const lastOfPrev = shuffledRound(n, seed, round - 1)[n - 1];
	if (order[0] === lastOfPrev) [order[0], order[1]] = [order[1], order[0]];
	return cycle.fonts[order[at]];
}

/** The text layers visible at `time`, in lane order. Preview and export both
 * go through here, so what you scrub past is what gets written out. Without
 * `chains`, every clip contributes its stored chain; anything that draws
 * passes one, or an interval clip renders clean. `beat` is the beats elapsed
 * at `time`, for lanes whose font or reveal follows the beat; null with no tempo. */
export function resolveTextLayersAt(
	timeline: TextTimeline | null | undefined,
	time: number,
	chains?: TextChainSource,
	beat?: number | null,
	bpm = 0,
): ResolvedTextLayer[] {
	if (!timeline?.enabled) return [];
	const layers: ResolvedTextLayer[] = [];
	for (const lane of timeline.lanes) {
		if (!lane.enabled) continue;
		const clip = clipAt(lane, time);
		if (!clip || !clip.text.trim() || lane.style.opacity <= 0) continue;
		// Opacity is applied by the GL composite, not baked into the raster, so
		// a fading clip reuses the lane's texture frame after frame.
		const weight = textClipWeight(clip, time);
		if (weight <= 0) continue;
		const effects = chains
			? chains(clip, time)
			: chainAtKeyTime(clip.effects, time - clip.start, time);
		const motion = textMotionOf(effects);
		const fontFamily = fontAtBeat(lane.style, beat, lane.id);
		const { x, y } = textClipPosition(clip, lane.style);
		let style: ResolvedTextStyle = lane.style;
		const still = isStillMotion(motion);
		const alphas = revealAlphas(lane.style.reveal, clip.text, {
			start: clip.start,
			end: clip.end,
			time,
			beat: beat ?? null,
			bpm,
		});
		if (
			weight < 1 ||
			motion.opacity < 1 ||
			!still ||
			alphas ||
			fontFamily !== style.fontFamily ||
			x !== style.x ||
			y !== style.y
		) {
			style = {
				...style,
				fontFamily,
				x,
				y,
				opacity: style.opacity * weight * motion.opacity,
			};
			if (!still) {
				const { dx, dy, scale, rotation } = motion;
				style.move = { dx, dy, scale, rotation };
			}
			const reveal = lane.style.reveal;
			if (alphas && reveal && reveal.unit !== "off")
				style.revealing = { unit: reveal.unit, alphas, ghost: reveal.ghost };
		}
		layers.push({
			key: clip.id,
			laneId: lane.id,
			clipId: clip.id,
			z: lane.z,
			text: clip.text,
			style,
			effects,
		});
	}
	return layers;
}

export function findTextClip(
	timeline: TextTimeline | null | undefined,
	clipId: string | null,
): TextClip | null {
	if (!clipId || !timeline) return null;
	for (const lane of timeline.lanes) {
		const clip = lane.clips.find((c) => c.id === clipId);
		if (clip) return clip;
	}
	return null;
}

/** The lane holding this clip: the style panel edits the lane, not the clip. */
export function findTextClipLane(
	timeline: TextTimeline | null | undefined,
	clipId: string | null,
): TextLane | null {
	if (!clipId || !timeline) return null;
	return (
		timeline.lanes.find((l) => l.clips.some((c) => c.id === clipId)) ?? null
	);
}

/** Apply one edit to every clip in `clipIds`; the same timeline back when
 * none of them is here. */
export function updateTextClips(
	timeline: TextTimeline,
	clipIds: Set<string>,
	fn: (clip: TextClip) => TextClip,
): TextTimeline {
	const lanes = updateClipsIn(timeline.lanes, clipIds, fn);
	return lanes === timeline.lanes ? timeline : { ...timeline, lanes };
}

/** Fonts every clip needs, so an export can await them before frame 0. */
export function textTimelineFonts(
	timeline: TextTimeline | null | undefined,
): string[] {
	const families = new Set<string>();
	for (const lane of timeline?.lanes ?? []) {
		families.add(lane.style.fontFamily);
		const cycle = lane.style.fontCycle;
		if (cycle?.enabled) for (const f of cycle.fonts) families.add(f);
	}
	return [...families];
}

export function updateLane(
	timeline: TextTimeline,
	laneId: string,
	fn: (lane: TextLane) => TextLane,
): TextTimeline {
	return { ...timeline, lanes: updateLaneIn(timeline.lanes, laneId, fn) };
}

export function replaceTextClip(
	timeline: TextTimeline,
	next: TextClip,
): TextTimeline {
	return { ...timeline, lanes: replaceClipIn(timeline.lanes, next) };
}

/** Text on or off. Turning it on with no lanes yet makes the first, at `z`. */
export function toggledTextTimeline(
	timeline: TextTimeline,
	z: number,
): TextTimeline {
	if (timeline.enabled) return { ...timeline, enabled: false };
	if (timeline.lanes.length > 0) return { ...timeline, enabled: true };
	return createTextTimeline(z);
}
