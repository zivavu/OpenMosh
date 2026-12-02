import { describe, expect, it } from "bun:test";
import {
	createMediaClip,
	createMediaLane,
	type MediaTimeline,
} from "../media/types";
import { createSourceEdit } from "../media/source-edit";
import {
	planMix,
	segmentEnvelope,
	trackClipRepeats,
	trackSourceEnds,
	trimSegment,
	videoClipRepeats,
	videoSourceEnds,
} from "./plan";
import { createAudioClip, createAudioLane, trackSourceId } from "./types";

function videoTimeline(
	clips: [number, number, number?][],
	audio = { muted: false, drives: false },
): MediaTimeline {
	const lane = createMediaLane("Layer 1", "vid");
	lane.audio = audio;
	lane.clips = clips.map(([s, e, into]) => createMediaClip(s, e, into ?? 0));
	return { enabled: true, lanes: [lane] };
}

describe("planMix", () => {
	it("plays a video clip's sound from its in-point", () => {
		const plan = planMix({
			timeline: videoTimeline([[2, 5, 1]]),
			edits: {},
			videos: { vid: 10 },
		});
		expect(plan).toHaveLength(1);
		expect(plan[0]).toMatchObject({ start: 2, end: 5, offset: 1, rate: 1 });
	});

	it("wraps with the picture when the clip outlasts the video", () => {
		const plan = planMix({
			timeline: videoTimeline([[0, 5, 2]]),
			edits: {},
			videos: { vid: 3 },
		});
		expect(plan.map((s) => [s.start, s.end, s.offset])).toEqual([
			[0, 1, 2],
			[1, 4, 0],
			[4, 5, 0],
		]);
	});

	it("follows the source's speed and span", () => {
		const edit = {
			...createSourceEdit(),
			speed: 2,
			span: { start: 1, end: 3 },
		};
		const plan = planMix({
			timeline: videoTimeline([[0, 2]]),
			edits: { vid: edit },
			videos: { vid: 10 },
		});
		// Two seconds of source per loop at 2x is one second of timeline.
		expect(plan.map((s) => [s.start, s.end, s.offset, s.rate])).toEqual([
			[0, 1, 1, 2],
			[1, 2, 1, 2],
		]);
	});

	it("leaves muted lanes, detached clips and images silent", () => {
		expect(
			planMix({
				timeline: videoTimeline([[0, 2]], {
					muted: true,
					drives: false,
				}),
				edits: {},
				videos: { vid: 10 },
			}),
		).toHaveLength(0);
		const detached = videoTimeline([[0, 2]]);
		detached.lanes[0].clips[0].audioDetached = true;
		expect(
			planMix({ timeline: detached, edits: {}, videos: { vid: 10 } }),
		).toHaveLength(0);
		expect(
			planMix({ timeline: videoTimeline([[0, 2]]), edits: {}, videos: {} }),
		).toHaveLength(0);
	});

	it("plays library tracks once, with clip and source gain multiplied", () => {
		const lane = createAudioLane("Music", true);
		const clip = createAudioClip(1, 4, trackSourceId("song"), 10);
		clip.gain = 0.5;
		lane.clips = [clip];
		const plan = planMix({
			timeline: { enabled: true, lanes: [], audioLanes: [lane] },
			edits: {},
			videos: {},
			sourceGains: { [trackSourceId("song")]: 2 },
		});
		expect(plan).toHaveLength(1);
		expect(plan[0]).toMatchObject({
			start: 1,
			end: 4,
			offset: 10,
			gain: 1,
			drives: true,
		});
	});
});

describe("looping tracks", () => {
	it("starts a looped track over when it runs out, and plays an unlooped one once", () => {
		const lane = createAudioLane("Beat");
		const clip = createAudioClip(0, 10, trackSourceId("beat"), 1);
		lane.clips = [clip];
		const input = {
			timeline: { enabled: true, lanes: [], audioLanes: [lane] },
			edits: {},
			videos: {},
			tracks: { [trackSourceId("beat")]: 4 },
		};
		expect(planMix(input).map((s) => [s.start, s.end, s.offset])).toEqual([
			[0, 10, 1],
		]);
		clip.loop = true;
		expect(planMix(input).map((s) => [s.start, s.end, s.offset])).toEqual([
			[0, 3, 1],
			[3, 7, 0],
			[7, 10, 0],
		]);
	});

	it("plays detached video sound once until looped", () => {
		const lane = createAudioLane("Detached");
		const clip = createAudioClip(0, 5, "vid", 2);
		lane.clips = [clip];
		const input = {
			timeline: { enabled: true, lanes: [], audioLanes: [lane] },
			edits: {},
			videos: { vid: 3 },
		};
		expect(planMix(input).map((s) => [s.start, s.end, s.offset])).toEqual([
			[0, 1, 2],
		]);
		clip.loop = true;
		expect(planMix(input).map((s) => [s.start, s.end, s.offset])).toEqual([
			[0, 1, 2],
			[1, 4, 0],
			[4, 5, 0],
		]);
	});
});

describe("repeat points", () => {
	it("marks where a clip's media starts over", () => {
		expect(
			videoClipRepeats(undefined, 3, { start: 0, end: 5, sourceStart: 2 }),
		).toEqual([1, 4]);
		expect(trackClipRepeats({ start: 2, end: 10, sourceStart: 0 }, 4)).toEqual([
			6,
		]);
		expect(
			videoClipRepeats(undefined, 10, { start: 0, end: 5, sourceStart: 0 }),
		).toEqual([]);
	});
});

describe("trimSegment", () => {
	it("moves the offset with the cut, at the segment's rate", () => {
		const [seg] = planMix({
			timeline: videoTimeline([[0, 4]]),
			edits: { vid: { ...createSourceEdit(), speed: 2 } },
			videos: { vid: 100 },
		});
		expect(trimSegment(seg, 1, 3)).toMatchObject({
			start: 1,
			end: 3,
			offset: 2,
		});
		expect(trimSegment(seg, 5, 6)).toBeNull();
	});
});

describe("segmentEnvelope", () => {
	it("breaks at the fade edges", () => {
		const lane = createAudioLane("Voice");
		const clip = createAudioClip(0, 10, trackSourceId("v"));
		clip.fadeInSec = 2;
		clip.fadeOutSec = 4;
		lane.clips = [clip];
		const [seg] = planMix({
			timeline: { enabled: true, lanes: [], audioLanes: [lane] },
			edits: {},
			videos: {},
		});
		expect(segmentEnvelope(seg)).toEqual([
			{ t: 0, gain: 0 },
			{ t: 2, gain: 1 },
			{ t: 6, gain: 1 },
			{ t: 10, gain: 0 },
		]);
	});

	it("traces a bent curve with points across each ramp", () => {
		const lane = createAudioLane("Voice");
		const clip = createAudioClip(0, 10, trackSourceId("v"));
		clip.fadeInSec = 2;
		clip.fadeCurve = "slow";
		lane.clips = [clip];
		const [seg] = planMix({
			timeline: { enabled: true, lanes: [], audioLanes: [lane] },
			edits: {},
			videos: {},
		});
		const envelope = segmentEnvelope(seg);
		const ramp = envelope.filter((p) => p.t > 0 && p.t < 2);
		expect(ramp.length).toBeGreaterThan(10);
		const mid = envelope.find((p) => p.t === 1);
		expect(mid?.gain).toBeCloseTo(0.125);
		expect(envelope.at(-1)).toEqual({ t: 10, gain: 1 });
	});
});

describe("source ends", () => {
	it("finds where a video runs out past the clip's end, and every restart after", () => {
		const clip = { start: 2, sourceStart: 1 };
		expect(videoSourceEnds(undefined, 4, clip, 12)).toEqual([5, 9]);
		expect(videoSourceEnds(undefined, 4, clip, 12, false)).toEqual([5]);
	});

	it("gives a track that plays once a single end, a looping one each restart", () => {
		const clip = { start: 1, sourceStart: 2 };
		expect(trackSourceEnds(clip, 5, 20)).toEqual([4]);
		expect(trackSourceEnds({ ...clip, loop: true }, 5, 12)).toEqual([4, 9]);
	});
});

describe("bouncing clips", () => {
	it("plays the sound back the other way between turns", () => {
		const timeline = videoTimeline([[0, 10, 1]]);
		timeline.lanes[0].clips[0].bounce = true;
		const plan = planMix({ timeline, edits: {}, videos: { vid: 4 } });
		expect(plan.map((s) => [s.start, s.end, s.offset, !!s.reversed])).toEqual([
			[0, 3, 1, false],
			[3, 7, 4, true],
			[7, 10, 0, false],
		]);
		expect(trimSegment(plan[1], 4, 7)?.offset).toBe(3);
		expect(videoClipRepeats(undefined, 4, timeline.lanes[0].clips[0])).toEqual([
			3, 7,
		]);
	});

	it("bounces detached sound with its picture", () => {
		const lane = createAudioLane("Detached");
		const clip = createAudioClip(0, 6, "vid", 0);
		clip.bounce = true;
		lane.clips = [clip];
		const plan = planMix({
			timeline: { enabled: true, lanes: [], audioLanes: [lane] },
			edits: {},
			videos: { vid: 4 },
		});
		expect(plan.map((s) => [s.start, s.end, !!s.reversed])).toEqual([
			[0, 4, false],
			[4, 6, true],
		]);
	});
});
