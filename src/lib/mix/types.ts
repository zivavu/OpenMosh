import { finiteOr, records } from "../records";
import { normalizeFadeCurve, type FadeCurve } from "../timeline/fade-curve";
import {
	fitClipsToDuration,
	MIN_CLIP_LENGTH,
	sortClips,
	type SourceAnchor,
	type TimelineClip,
} from "../timeline/clips";
import {
	clipSourcePosition,
	sourceSpeed,
	type SourceEdit,
} from "../media/source-edit";

/** Audio sources that live in the track library rather than the media pool. */
export const TRACK_SOURCE_PREFIX = "track:";

export function trackSourceId(trackId: string): string {
	return TRACK_SOURCE_PREFIX + trackId;
}

/** The library id behind a `track:` source, or null for a pool source. */
export function trackIdOf(sourceId: string): string | null {
	return sourceId.startsWith(TRACK_SOURCE_PREFIX)
		? sourceId.slice(TRACK_SOURCE_PREFIX.length)
		: null;
}

/** How an audio clip's start trims, as in a DAW: the sound holds still and the edge
 * uncovers or hides it, at the source's own speed, down to where the file begins. */
export function audioSourceAnchor(
	edits?: Record<string, SourceEdit>,
): SourceAnchor<AudioClip> {
	const rate = (c: AudioClip) =>
		sourceSpeed(c.sourceId ? edits?.[c.sourceId] : undefined);
	return {
		slack: (c) => c.sourceStart / rate(c),
		move: (c, step) => ({
			...c,
			// A clip that starts on a bounce's way back walks its media the other way.
			sourceStart: Math.max(
				0,
				c.sourceStart + (c.bounceBack ? -step : step) * rate(c),
			),
		}),
	};
}

/** Linear gain the clip volume reaches: +6 dB of headroom over unity. */
export const MAX_GAIN = 2;

/** One span of sound on an audio lane. */
export interface AudioClip extends TimelineClip {
	/** Seconds into the source the clip starts at. */
	sourceStart: number;
	/** A pool source (a video's own audio) or a `track:` library source. */
	sourceId: string | null;
	/** Linear, 1 = as recorded. Absent means 1. */
	gain?: number;
	fadeInSec?: number;
	fadeOutSec?: number;
	/** Absent means linear. */
	fadeCurve?: FadeCurve;
	/** Starts the file over when it runs out, for as long as the clip lasts. */
	loop?: boolean;
	/** A video's sound detached from a bouncing clip: it bounces with the picture. */
	bounce?: boolean;
	bounceBack?: boolean;
}

export interface AudioLane {
	id: string;
	name: string;
	/** Off mutes the lane. */
	enabled: boolean;
	/** Whether this lane's sound feeds the audio links: what the effects react to. */
	drives: boolean;
	clips: AudioClip[];
}

/** How a media lane's videos sound. The picture and its audio share one clip. */
export interface LaneAudio {
	muted: boolean;
	drives: boolean;
}

export const DEFAULT_LANE_AUDIO: LaneAudio = {
	muted: false,
	drives: false,
};

/** Lanes saved before they carried sound stay silent, so an old project sounds as it did. */
export const LEGACY_LANE_AUDIO: LaneAudio = {
	...DEFAULT_LANE_AUDIO,
	muted: true,
};

export const MAX_AUDIO_LANES = 12;

let idCounter = 0;
function nextId(prefix: string): string {
	idCounter += 1;
	return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export function createAudioClip(
	start: number,
	end: number,
	sourceId: string | null,
	sourceStart = 0,
): AudioClip {
	return { id: nextId("aclip"), start, end, sourceStart, sourceId };
}

/** "Audio N", the lowest N no lane already goes by. */
export function nextAudioLaneName(lanes: AudioLane[]): string {
	const taken = new Set(lanes.map((l) => l.name));
	let n = 1;
	while (taken.has(`Audio ${n}`)) n++;
	return `Audio ${n}`;
}

export function createAudioLane(name: string, drives = false): AudioLane {
	return {
		id: nextId("alane"),
		name,
		enabled: true,
		drives,
		clips: [],
	};
}

/** Cut the clip covering `at` into two; the right half picks up where the left stopped.
 * `edits` covers a video's sound, walked at the picture's speed and trim; `durations`
 * its length, which a bouncing clip turns at. */
export function splitAudioClipAt(
	lane: AudioLane,
	at: number,
	edits?: Record<string, SourceEdit>,
	durations?: Record<string, number>,
): AudioLane {
	const clip = lane.clips.find((c) => at > c.start && at < c.end);
	if (!clip) return lane;
	if (at - clip.start < MIN_CLIP_LENGTH || clip.end - at < MIN_CLIP_LENGTH) {
		return lane;
	}
	const left: AudioClip = { ...clip, end: at, fadeOutSec: undefined };
	const length = clip.sourceId ? durations?.[clip.sourceId] : undefined;
	const reached = clipSourcePosition(
		clip.sourceId ? edits?.[clip.sourceId] : undefined,
		at - clip.start,
		clip.sourceStart,
		clip.bounce && length ? { length, back: clip.bounceBack } : null,
	);
	const right: AudioClip = {
		...clip,
		id: nextId("aclip"),
		start: at,
		sourceStart: reached.time,
		bounceBack: reached.back || undefined,
		fadeInSec: undefined,
	};
	return {
		...lane,
		clips: sortClips([
			...lane.clips.filter((c) => c.id !== clip.id),
			left,
			right,
		]),
	};
}

/** Lay `clip` over the lane like a recorded take: what it covers goes, and clips
 * straddling its edges are cut there. */
export function punchInAudioClip(
	lane: AudioLane,
	clip: AudioClip,
	edits?: Record<string, SourceEdit>,
	durations?: Record<string, number>,
): AudioLane {
	const cut = splitAudioClipAt(
		splitAudioClipAt(lane, clip.start, edits, durations),
		clip.end,
		edits,
		durations,
	);
	return {
		...cut,
		clips: sortClips([
			...cut.clips.filter((c) => c.end <= clip.start || c.start >= clip.end),
			clip,
		]),
	};
}

export function normalizeAudioLanes(raw: unknown): AudioLane[] {
	return records<AudioLane>(raw).map((lane, i) => ({
		id: lane.id ?? nextId("alane"),
		name: lane.name ?? `Audio ${i + 1}`,
		enabled: lane.enabled !== false,
		drives: !!lane.drives,
		clips: records<AudioClip>(lane.clips).map((c) => ({
			id: c.id ?? nextId("aclip"),
			start: finiteOr(c.start, 0),
			end: finiteOr(c.end, 0),
			sourceStart: finiteOr(c.sourceStart, 0),
			sourceId: c.sourceId ?? null,
			gain: finiteOr(c.gain, undefined),
			fadeInSec: finiteOr(c.fadeInSec, undefined),
			fadeOutSec: finiteOr(c.fadeOutSec, undefined),
			fadeCurve: normalizeFadeCurve(c.fadeCurve),
			loop: c.loop || undefined,
			bounce: c.bounce || undefined,
			bounceBack: (c.bounce && c.bounceBack) || undefined,
		})),
	}));
}

export function normalizeLaneAudio(raw: unknown): LaneAudio {
	if (!raw || typeof raw !== "object") return { ...LEGACY_LANE_AUDIO };
	const a = raw as Partial<LaneAudio>;
	return {
		muted: !!a.muted,
		drives: !!a.drives,
	};
}

export function fitAudioLanes(
	lanes: AudioLane[],
	duration: number,
): AudioLane[] {
	const next = lanes.map((lane) => fitClipsToDuration(lane, duration));
	return next.some((l, i) => l !== lanes[i]) ? next : lanes;
}

/** Point every clip on `from` at `to`, e.g. when the song is swapped. */
export function retargetAudioSource(
	lanes: AudioLane[],
	from: string,
	to: string,
): AudioLane[] {
	return lanes.map((lane) =>
		lane.clips.some((c) => c.sourceId === from)
			? {
					...lane,
					clips: lane.clips.map((c) =>
						c.sourceId === from ? { ...c, sourceId: to } : c,
					),
				}
			: lane,
	);
}

/** Point these clips at another source; their spans and offsets stay. */
export function setAudioClipSources(
	lanes: AudioLane[],
	clipIds: string[],
	sourceId: string,
): AudioLane[] {
	const ids = new Set(clipIds);
	return lanes.map((lane) =>
		lane.clips.some((c) => ids.has(c.id))
			? {
					...lane,
					clips: lane.clips.map((c) =>
						ids.has(c.id) ? { ...c, sourceId } : c,
					),
				}
			: lane,
	);
}

/** Drop every clip playing `sourceId`; lanes this empties go too. */
export function removeAudioSource(
	lanes: AudioLane[],
	sourceId: string,
): AudioLane[] {
	return removeAudioClips(lanes, (c) => c.sourceId === sourceId);
}

/** Drop the clips playing `sourceId` that overlap `start`..`end`, as a video clip's
 * sound goes back to it; lanes this empties go too. */
export function removeAudioSourceIn(
	lanes: AudioLane[],
	sourceId: string,
	start: number,
	end: number,
): AudioLane[] {
	return removeAudioClips(
		lanes,
		(c) => c.sourceId === sourceId && c.start < end && c.end > start,
	);
}

function removeAudioClips(
	lanes: AudioLane[],
	drop: (clip: AudioClip) => boolean,
): AudioLane[] {
	const plays = (l: AudioLane) => l.clips.some(drop);
	if (!lanes.some(plays)) return lanes;
	return lanes
		.filter((lane) => !plays(lane) || !lane.clips.every(drop))
		.map((lane) =>
			plays(lane)
				? { ...lane, clips: lane.clips.filter((c) => !drop(c)) }
				: lane,
		);
}

/** Sources the audio lanes reference, pool and library alike. */
export function audioLaneSourceIds(lanes: AudioLane[] | undefined): string[] {
	const ids = new Set<string>();
	for (const lane of lanes ?? []) {
		for (const clip of lane.clips) if (clip.sourceId) ids.add(clip.sourceId);
	}
	return [...ids];
}

/** The latest clip end on any audio lane. */
export function audioLanesEnd(lanes: AudioLane[] | undefined): number {
	let end = 0;
	for (const lane of lanes ?? []) {
		for (const clip of lane.clips) end = Math.max(end, clip.end);
	}
	return end;
}
