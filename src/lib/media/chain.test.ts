import { describe, expect, test } from "bun:test";
import { chainClipMoshSnapshot } from "../editor/chain-clip";
import type { MoshOptions } from "../editor/mosh";
import type { Preset } from "../effects";
import {
	applyBpmToMediaClips,
	autoOnSlideshow,
	autoOnSlideshows,
	clearMediaClips,
	dealMediaClipSources,
	fillMediaClipsFromPreset,
	restoreMediaClipMosh,
	rollMediaClips,
	setMediaClipsMode,
	syncMediaClipsToPreset,
} from "./chain";
import { updateMediaClips } from "./resolve";
import {
	createMediaClip,
	createMediaLane,
	EMPTY_MEDIA_TIMELINE,
	type MediaClip,
	type MediaTimeline,
} from "./types";

describe("autoOnSlideshow", () => {
	test("starts a clean clip on a slideshow in auto", () => {
		const clip = autoOnSlideshow(createMediaClip(0, 4), true);
		expect(clip.mode).toBe("interval");
		expect(typeof clip.seed).toBe("number");
	});

	test("leaves other media alone", () => {
		expect(autoOnSlideshow(createMediaClip(0, 4), false).mode).toBe("static");
	});

	test("keeps a chain the clip already has", () => {
		const clip = createMediaClip(0, 4);
		clip.effects[0] = { ...clip.effects[0], enabled: true };
		expect(autoOnSlideshow(clip, true)).toBe(clip);
	});

	test("goes by the source a clip inherits from its lane", () => {
		const lane = createMediaLane("Media 1", "cuts-1", 0);
		lane.clips = [createMediaClip(0, 4), createMediaClip(4, 8, 0, "img-1")];
		const timeline: MediaTimeline = { ...EMPTY_MEDIA_TIMELINE, lanes: [lane] };
		const next = autoOnSlideshows(
			timeline,
			lane.clips.map((c) => c.id),
			(id) => id === "cuts-1",
		);
		expect(next.lanes[0].clips.map((c) => c.mode)).toEqual([
			"interval",
			"static",
		]);
	});
});

const OPTIONS: MoshOptions = {
	moshMin: 2,
	moshMax: 3,
	randomizeOrder: true,
	moshAudioLink: false,
	moshAudioLinkStrength: 0,
	hasAudio: false,
};

const PRESET: Preset = {
	name: "crunch",
	effects: [{ defId: "pixelate", enabled: true, values: {} }],
};

function twoLanes(): MediaTimeline {
	const a = createMediaLane("Media 1", "src-a", 0);
	a.clips = [createMediaClip(0, 4), createMediaClip(4, 8)];
	const b = createMediaLane("Media 2", "src-b", 1);
	b.clips = [createMediaClip(0, 8)];
	return { ...EMPTY_MEDIA_TIMELINE, lanes: [a, b] };
}

const clips = (t: MediaTimeline) => t.lanes.flatMap((l) => l.clips);
const enabledIds = (c: MediaClip) =>
	c.effects.filter((e) => e.enabled).map((e) => e.defId);

describe("media chain gestures", () => {
	test("reach only the clips asked for", () => {
		const timeline = twoLanes();
		const [first, second, third] = clips(timeline);
		const next = fillMediaClipsFromPreset(
			timeline,
			new Set([first.id, third.id]),
			PRESET,
		);
		const [f, s, t] = clips(next);
		expect(f.presetName).toBe("crunch");
		expect(t.presetName).toBe("crunch");
		expect(s).toBe(second);
	});

	test("hand back the same timeline when no clip matches", () => {
		const timeline = twoLanes();
		expect(clearMediaClips(timeline, new Set(["gone"]))).toBe(timeline);
	});

	test("clear drops the preset and leaves nothing on", () => {
		const timeline = twoLanes();
		const id = clips(timeline)[0].id;
		const filled = fillMediaClipsFromPreset(timeline, new Set([id]), PRESET);
		const [cleared] = clips(clearMediaClips(filled, new Set([id])));
		expect(cleared.presetName).toBeUndefined();
		expect(enabledIds(cleared)).toEqual([]);
	});

	test("a roll turns effects on and labels the clip a mosh", () => {
		const timeline = twoLanes();
		const id = clips(timeline)[0].id;
		const [rolled] = clips(rollMediaClips(timeline, new Set([id]), OPTIONS));
		expect(rolled.label).toBe("mosh");
		expect(enabledIds(rolled).length).toBeGreaterThan(0);
	});

	test("a roll on an auto clip only reseeds it", () => {
		const plain = twoLanes();
		const ids = new Set([clips(plain)[0].id]);
		const timeline = setMediaClipsMode(plain, ids, "interval");
		const [auto] = clips(timeline);
		const [rolled] = clips(rollMediaClips(timeline, ids, OPTIONS));
		expect(rolled.effects).toEqual(auto.effects);
		expect(rolled.mode).toBe("interval");
		expect(rolled.seed).not.toBe(auto.seed);
	});

	test("auto mode keeps a beat spacing until it is dropped with null", () => {
		const timeline = twoLanes();
		const ids = new Set([clips(timeline)[0].id]);
		const beat = setMediaClipsMode(timeline, ids, "interval", 0.5, 1);
		expect(clips(beat)[0]).toMatchObject({
			intervalSec: 0.5,
			intervalBeats: 1,
		});
		const kept = setMediaClipsMode(beat, ids, "interval", 0.25);
		expect(clips(kept)[0].intervalBeats).toBe(1);
		const dropped = setMediaClipsMode(beat, ids, "interval", 0.25, null);
		expect(clips(dropped)[0].intervalBeats).toBeUndefined();
	});
});

describe("syncMediaClipsToPreset", () => {
	const updated: Preset = {
		name: "crunch",
		effects: [{ defId: "mirror", enabled: true, values: {} }],
	};

	test("refreshes clips filled from the preset and left untouched", () => {
		const timeline = twoLanes();
		const id = clips(timeline)[0].id;
		const filled = fillMediaClipsFromPreset(timeline, new Set([id]), PRESET);
		const [synced] = clips(syncMediaClipsToPreset(filled, updated));
		expect(enabledIds(synced)).toEqual(["mirror"]);
	});

	test("leaves a clip that was edited since", () => {
		const timeline = twoLanes();
		const id = clips(timeline)[0].id;
		const filled = fillMediaClipsFromPreset(timeline, new Set([id]), PRESET);
		const edited = updateMediaClips(filled, new Set([id]), (c) => ({
			...c,
			modified: true,
		}));
		const [kept] = clips(syncMediaClipsToPreset(edited, updated));
		expect(enabledIds(kept)).toEqual(["pixelate"]);
	});

	test("leaves clips filled from another preset", () => {
		const timeline = twoLanes();
		const id = clips(timeline)[0].id;
		const filled = fillMediaClipsFromPreset(timeline, new Set([id]), PRESET);
		const other = { ...updated, name: "other" };
		expect(syncMediaClipsToPreset(filled, other)).toBe(filled);
	});
});

describe("applyBpmToMediaClips", () => {
	function beatClip(intervalSec: number, intervalBeats?: number) {
		const lane = createMediaLane("Media 1", "src-a");
		lane.clips = [{ ...createMediaClip(0, 8), intervalSec, intervalBeats }];
		return { ...EMPTY_MEDIA_TIMELINE, lanes: [lane] };
	}

	test("retimes a clip spaced in beats", () => {
		const next = applyBpmToMediaClips(beatClip(0.5, 2), 120);
		expect(clips(next)[0].intervalSec).toBe(1);
	});

	test("hands back the same timeline when nothing moves", () => {
		const timeline = beatClip(1, 2);
		expect(applyBpmToMediaClips(timeline, 120)).toBe(timeline);
	});

	test("ignores clips spaced in seconds and a BPM of zero", () => {
		const seconds = beatClip(0.3);
		expect(applyBpmToMediaClips(seconds, 120)).toBe(seconds);
		const beats = beatClip(0.5, 2);
		expect(applyBpmToMediaClips(beats, 0)).toBe(beats);
	});
});

describe("restoreMediaClipMosh", () => {
	test("puts a clip back on an earlier mosh", () => {
		const timeline = twoLanes();
		const id = clips(timeline)[0].id;
		const before = chainClipMoshSnapshot(clips(timeline)[0]);
		const rolled = rollMediaClips(timeline, new Set([id]), OPTIONS);
		const [restored] = clips(restoreMediaClipMosh(rolled, id, before));
		expect(enabledIds(restored)).toEqual([]);
		expect(restored.label).toBe(before.label);
	});
});

describe("dealMediaClipSources", () => {
	function row(count: number): MediaTimeline {
		const lane = createMediaLane("Media 1", "src-a");
		lane.clips = Array.from({ length: count }, (_, i) =>
			createMediaClip(i, i + 1),
		);
		return { ...EMPTY_MEDIA_TIMELINE, lanes: [lane] };
	}
	const dealt = (t: MediaTimeline) =>
		t.lanes[0].clips.map((c) => c.sourceId ?? t.lanes[0].sourceId);

	test("uses every source once before any comes round again", () => {
		const timeline = row(6);
		const ids = new Set(clips(timeline).map((c) => c.id));
		const pool = ["src-a", "src-b", "src-c"];
		for (let run = 0; run < 20; run++) {
			const order = dealt(dealMediaClipSources(timeline, ids, pool));
			expect([...order.slice(0, 3)].sort()).toEqual(pool);
			expect([...order.slice(3)].sort()).toEqual(pool);
		}
	});

	test("never deals the same source twice in a row across decks", () => {
		const timeline = row(12);
		const ids = new Set(clips(timeline).map((c) => c.id));
		for (let run = 0; run < 50; run++) {
			const order = dealt(
				dealMediaClipSources(timeline, ids, ["src-a", "src-b"]),
			);
			for (let i = 1; i < order.length; i++) {
				expect(order[i]).not.toBe(order[i - 1]);
			}
		}
	});

	test("leaves no override on a clip dealt its lane's own source", () => {
		const timeline = row(1);
		const ids = new Set(clips(timeline).map((c) => c.id));
		const [clip] = clips(dealMediaClipSources(timeline, ids, ["src-a"]));
		expect(clip.sourceId).toBeUndefined();
	});

	test("leaves the timeline alone with an empty pool or no match", () => {
		const timeline = row(2);
		const ids = new Set(clips(timeline).map((c) => c.id));
		expect(dealMediaClipSources(timeline, ids, [])).toBe(timeline);
		expect(dealMediaClipSources(timeline, new Set(["x"]), ["src-b"])).toBe(
			timeline,
		);
	});
});
