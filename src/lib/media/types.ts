import { finiteOr, records } from "../records";
import { normalizeFadeCurve, type FadeCurve } from "../timeline/fade-curve";
import { restoreEffects } from "../effects";
import type { EffectInstance } from "../effects/types";
import {
	cloneChainEffects,
	normalizeChainFields,
	normalizeLaneSettings,
	type ChainClip,
	splitChainClipAt,
	type LaneSettings,
} from "../editor/chain-clip";
import { cleanEffects } from "../editor/sequence";
import type { TextOverlayBlendMode } from "../text-overlay";
import {
	clipFadeWeight,
	fitClipsToDuration,
	type SourceAnchor,
} from "../timeline/clips";
import {
	DEFAULT_LANE_AUDIO,
	fitAudioLanes,
	normalizeAudioLanes,
	normalizeLaneAudio,
	type AudioLane,
	type LaneAudio,
} from "../mix/types";

import {
	clipSourcePosition,
	SPEED_MAX,
	SPEED_MIN,
	sourceSpeed,
	type BounceWalk,
	type SourceEdit,
} from "./source-edit";
import { normalizeClipTransition, type ClipTransition } from "./transition";
import {
	normalizeLaneKeyLinks,
	normalizeLaneKeys,
	type LaneKeyLinks,
	type LaneKeys,
} from "./lane-keys";

export { MIN_CLIP_LENGTH } from "../timeline/clips";

/** How a layer's media is sized against the frame before its own scale. */
export type MediaFit = "contain" | "cover" | "stretch";

export const MEDIA_FIT_OPTIONS: { label: string; value: MediaFit }[] = [
	{ label: "contain", value: "contain" },
	{ label: "cover", value: "cover" },
	{ label: "stretch", value: "stretch" },
];

/** How a lane's media is placed and composited, the media counterpart to TextStyle. */
export interface MediaStyle {
	/** Centre of the layer, normalized (x: left→right, y: top→bottom). */
	x: number;
	y: number;
	/** Multiplier on the fitted size. 1 = exactly the fit. */
	scale: number;
	/** Per-axis stretch on top of `scale`. 1 = none. */
	scaleX: number;
	scaleY: number;
	/** Clockwise, in degrees. */
	rotation: number;
	fit: MediaFit;
	/** 0..1, applied by the GL composite. */
	opacity: number;
	blendMode: TextOverlayBlendMode;
	/** Room around the media for its own effects to spread into, as a fraction of the
	 * media's size per side. */
	bleed: number;
	/** How much of that margin is a fade rather than a hard edge, 0..1. Measured
	 * within the margin alone, so it never eats into the media. */
	bleedFade: number;
	/** Slideshows only: every slide drawn in the slideshow's frame, as it fit them. */
	slideFrame: boolean;
}

/** One span of media on a lane. A chain clip: the effects run on this clip's media
 * alone, so a lane cut in two can mosh each half differently. */
export interface MediaClip extends ChainClip {
	/** Seconds into the source the clip starts at. Ignored by image sources. */
	sourceStart: number;
	/** What this clip draws when it isn't the lane's own source. Absent = the lane's. */
	sourceId?: string;
	/** Models only: how fast the animation plays. Absent means 1. */
	speed?: number;
	/** Models only: which of the file's animations plays. Absent means the first. */
	animation?: number;
	/** Fade the layer in over this many seconds from the clip's start, and out over
	 * `fadeOutSec` before its end. */
	fadeInSec?: number;
	fadeOutSec?: number;
	/** Absent means linear. */
	fadeCurve?: FadeCurve;
	/** Linear volume of the video's own sound on this clip. Absent means 1. */
	gain?: number;
	/** The sound was moved onto an audio lane, so the clip plays silent. */
	audioDetached?: boolean;
	/** Blends in from the clip before it on the lane, or from nothing after a gap. */
	transition?: ClipTransition;
	/** Videos only: at the end of the media it plays backward to the start, and on. */
	bounce?: boolean;
	/** A bouncing clip starts on a backward pass: the right half of a split made there. */
	bounceBack?: boolean;
	/** Added from a saved single edit, which "Update from single edit" reads again. */
	single?: SingleLink;
}

export interface SingleLink {
	sessionKey: string;
	name: string;
}

function normalizeSingleLink(raw: unknown): SingleLink | undefined {
	const link = raw as Partial<SingleLink> | null | undefined;
	return typeof link?.sessionKey === "string"
		? { sessionKey: link.sessionKey, name: String(link.name ?? "") }
		: undefined;
}

/** How a clip walks its media: bouncing once its length is known, else wrapping. */
export function clipBounceWalk(
	clip: { bounce?: boolean; bounceBack?: boolean },
	length: number | undefined,
): BounceWalk | null {
	return clip.bounce && length && length > 0
		? { length, back: clip.bounceBack }
		: null;
}

/** A media layer: a source from the pool, drawn with the lane's placement and chain. */
export interface MediaLane {
	id: string;
	name: string;
	enabled: boolean;
	/** Order among *all* layers, media and text alike. Higher sits on top. */
	z: number;
	/** Into the media pool. Null on a lane whose source was removed. */
	sourceId: string | null;
	style: MediaStyle;
	clips: MediaClip[];
	/** How this lane's auto clips roll and its links follow the music. Absent = defaults. */
	settings?: LaneSettings;
	/** How the lane's videos sound. */
	audio?: LaneAudio;
	/** Placement keyed over the timeline, in its seconds, shared by every clip. */
	keys?: LaneKeys;
	/** Placement values that follow a group's curve. */
	keyLinks?: LaneKeyLinks;
}

export interface MediaTimeline {
	enabled: boolean;
	lanes: MediaLane[];
	/** Sound-only lanes: music, voice-over, detached video audio. Editor mode only. */
	audioLanes?: AudioLane[];
}

export const DEFAULT_MEDIA_STYLE: MediaStyle = {
	x: 0.5,
	y: 0.5,
	scale: 1,
	scaleX: 1,
	scaleY: 1,
	rotation: 0,
	fit: "contain",
	opacity: 1,
	blendMode: "normal",
	bleed: 0,
	bleedFade: 0.5,
	slideFrame: true,
};

/** What a layer saved before bleed had a setting loaded with, and keeps. */
const LEGACY_BLEED = 0.25;

export const EMPTY_MEDIA_TIMELINE: MediaTimeline = {
	enabled: false,
	lanes: [],
};

/** A sanity cap, not a frame budget: each lane is a full-frame buffer. */
export const MAX_MEDIA_LANES = 20;

let idCounter = 0;
function nextId(prefix: string): string {
	idCounter += 1;
	return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export function createMediaClip(
	start: number,
	end: number,
	sourceStart = 0,
	sourceId?: string,
): MediaClip {
	const clip: MediaClip = {
		id: nextId("mclip"),
		start,
		end,
		sourceStart,
		mode: "static",
		label: "clean",
		// The same all-disabled list the main chain starts from, hidden effects respected.
		effects: cleanEffects(),
	};
	if (sourceId) clip.sourceId = sourceId;
	return clip;
}

export function mediaClipSpeed(clip: MediaClip): number {
	return clip.speed ?? 1;
}

/** A stored rate held to the dialog's range; 1 is dropped. */
function normalizeClipSpeed(raw: unknown): number | undefined {
	if (typeof raw !== "number" || !Number.isFinite(raw) || raw === 1) return;
	return Math.min(SPEED_MAX, Math.max(SPEED_MIN, raw));
}

/** How strongly the clip's layer shows at `time`, 1 unless a fade is ramping. */
export function mediaClipWeight(clip: MediaClip, time: number): number {
	return clipFadeWeight(
		clip,
		clip.fadeInSec,
		clip.fadeOutSec,
		time,
		clip.fadeCurve,
	);
}

/** The media a clip plays over time, as its start trim sees it. */
export interface TimedClipMedia {
	edit?: SourceEdit;
	/** The file's length, when known. */
	length?: number;
}

/** How a media clip's start trims, as in a DAW: a timed source (a video, a
 * slideshow's cuts) holds still and the edge uncovers or hides it, back to where its
 * span begins. Anything else (`timed` null) has no in-point and slides freely. */
export function mediaSourceAnchor(
	timed: (clip: MediaClip) => TimedClipMedia | null,
): SourceAnchor<MediaClip> {
	return {
		slack: (c) => {
			const media = timed(c);
			if (!media) return Infinity;
			const rate = sourceSpeed(media.edit);
			const span = media.edit?.span;
			// Going left on a backward pass walks the media forward, toward its end.
			if (c.bounceBack) {
				const end = span?.end ?? media.length;
				return end ? Math.max(0, end - c.sourceStart) / rate : 0;
			}
			return Math.max(0, c.sourceStart - (span?.start ?? 0)) / rate;
		},
		move: (c, step) => {
			const media = timed(c);
			if (!media) return c;
			const rate = sourceSpeed(media.edit);
			return {
				...c,
				sourceStart: Math.max(
					media.edit?.span?.start ?? 0,
					c.sourceStart + (c.bounceBack ? -step : step) * rate,
				),
			};
		},
	};
}

/** Cut the clip covering `at` into two. The right half picks up the source time
 * the left reached, walked at its source's speed and trim, and a bouncing one its
 * direction too. */
export function splitMediaClipAt(
	lane: MediaLane,
	at: number,
	edits?: Record<string, SourceEdit>,
	durations?: Record<string, number>,
	/** A source whose own beats tick its clips' rolls: both halves keep the seed. */
	hasBeats?: (sourceId: string) => boolean,
): MediaLane {
	return splitChainClipAt(
		lane,
		at,
		() => nextId("mclip"),
		(half, clip) => {
			const sourceId = clip.sourceId ?? lane.sourceId ?? "";
			const reached = clipSourcePosition(
				edits?.[sourceId],
				(at - clip.start) * mediaClipSpeed(clip),
				clip.sourceStart,
				clipBounceWalk(clip, durations?.[sourceId]),
			);
			return {
				...half,
				sourceStart: reached.time,
				bounceBack: reached.back || undefined,
				transition: undefined,
				...(hasBeats?.(sourceId) ? { seed: clip.seed } : {}),
			};
		},
	);
}

export function createMediaLane(
	name: string,
	sourceId: string | null = null,
	z = 0,
	style: MediaStyle = DEFAULT_MEDIA_STYLE,
): MediaLane {
	return {
		id: nextId("mlane"),
		name,
		enabled: true,
		z,
		sourceId,
		style: { ...style },
		clips: [],
		audio: { ...DEFAULT_LANE_AUDIO },
	};
}

/** Add an empty lane, named after its position. `z` comes from the caller. */
export function appendMediaLane(
	timeline: MediaTimeline,
	sourceId: string | null,
	z = 0,
): MediaTimeline {
	return {
		...timeline,
		lanes: [
			...timeline.lanes,
			createMediaLane(`Media ${timeline.lanes.length + 1}`, sourceId, z),
		],
	};
}

/** A copy of `lane` at `z`. Every id is fresh: the renderer keys per-effect state
 * by instance id. */
export function duplicateMediaLane(lane: MediaLane, z: number): MediaLane {
	return {
		...lane,
		id: nextId("mlane"),
		name: `${lane.name} copy`,
		z,
		style: { ...lane.style },
		...(lane.keys && { keys: normalizeLaneKeys(lane.keys) }),
		...(lane.keyLinks && { keyLinks: normalizeLaneKeyLinks(lane.keyLinks) }),
		clips: lane.clips.map((clip) => ({
			...clip,
			id: nextId("mclip"),
			effects: cloneChainEffects(clip.effects),
		})),
	};
}

function withLaneKeys(
	raw: unknown,
	rawLinks: unknown,
): { keys?: LaneKeys; keyLinks?: LaneKeyLinks } {
	const keys = normalizeLaneKeys(raw);
	const keyLinks = normalizeLaneKeyLinks(rawLinks);
	return { ...(keys && { keys }), ...(keyLinks && { keyLinks }) };
}

/** A clip saved with no chain at all is backfilled, not left switch-less. */
function clipEffects(saved: unknown): EffectInstance[] {
	const hydrated = restoreEffects(saved);
	return hydrated.length > 0 ? hydrated : cleanEffects();
}

/** Fill in anything a saved timeline predates or dropped. */
export function normalizeMediaTimeline(raw: unknown): MediaTimeline {
	if (!raw || typeof raw !== "object") return { ...EMPTY_MEDIA_TIMELINE };
	const t = raw as Partial<MediaTimeline>;
	const lanes = records<MediaLane>(t.lanes);
	return {
		enabled: !!t.enabled,
		audioLanes: normalizeAudioLanes(t.audioLanes),
		lanes: lanes.map((lane, i) => ({
			id: lane.id ?? nextId("mlane"),
			name: lane.name ?? `Media ${i + 1}`,
			enabled: lane.enabled !== false,
			z: finiteOr(lane.z, i),
			sourceId: lane.sourceId ?? null,
			style: {
				...DEFAULT_MEDIA_STYLE,
				bleed: LEGACY_BLEED,
				...(lane.style ?? {}),
			},
			...withLaneKeys(lane.keys, lane.keyLinks),
			settings: normalizeLaneSettings(lane.settings),
			audio: normalizeLaneAudio(lane.audio),
			clips: records<MediaClip>(lane.clips).map((raw) => {
				const clip = raw as Partial<MediaClip> & { fadeSec?: number };
				// Lanes saved before clips carried their own chain held one for the whole lane:
				// every clip inherits a copy.
				const legacyChain = (lane as { effects?: unknown }).effects;
				const effects = Array.isArray(clip.effects)
					? clipEffects(clip.effects)
					: clipEffects(legacyChain);
				return {
					id: clip.id ?? nextId("mclip"),
					start: finiteOr(clip.start, 0),
					end: finiteOr(clip.end, 0),
					sourceStart: finiteOr(clip.sourceStart, 0),
					sourceId: clip.sourceId ?? undefined,
					speed: normalizeClipSpeed(clip.speed),
					animation:
						Number.isInteger(clip.animation) && clip.animation! > 0
							? clip.animation
							: undefined,
					// Saved before the two edges split, `fadeSec` ramped both.
					fadeInSec: finiteOr(clip.fadeInSec ?? clip.fadeSec, undefined),
					fadeOutSec: finiteOr(clip.fadeOutSec ?? clip.fadeSec, undefined),
					fadeCurve: normalizeFadeCurve(clip.fadeCurve),
					gain: finiteOr(clip.gain, undefined),
					audioDetached: clip.audioDetached || undefined,
					transition: normalizeClipTransition(clip.transition),
					bounce: clip.bounce || undefined,
					bounceBack: (clip.bounce && clip.bounceBack) || undefined,
					single: normalizeSingleLink(clip.single),
					...normalizeChainFields(clip, effects),
				};
			}),
		})),
	};
}

/** Pull every lane's clips back inside a timeline that just got shorter. Kept by
 * identity when nothing overhangs. */
export function fitMediaTimeline(
	timeline: MediaTimeline,
	duration: number,
): MediaTimeline {
	if (duration <= 0) return timeline;
	const lanes = timeline.lanes.map((lane) =>
		fitClipsToDuration(lane, duration),
	);
	const audioLanes = timeline.audioLanes
		? fitAudioLanes(timeline.audioLanes, duration)
		: undefined;
	return lanes.some((l, i) => l !== timeline.lanes[i]) ||
		audioLanes !== timeline.audioLanes
		? { ...timeline, lanes, audioLanes }
		: timeline;
}
