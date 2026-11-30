import { describe, expect, test } from "bun:test";
import { chainClipMoshSnapshot } from "../editor/chain-clip";
import type { MoshOptions } from "../editor/mosh";
import type { Preset } from "../effects";
import {
	applyBpmToTextClips,
	clearTextClips,
	fillTextClipsFromPreset,
	restoreTextClipMosh,
	rollTextClips,
	setTextClipsMode,
	syncTextClipsToPreset,
} from "./chain";
import { updateTextClips } from "./resolve";
import {
	createTextClip,
	createTextLane,
	EMPTY_TEXT_TIMELINE,
	type TextClip,
	type TextTimeline,
} from "./types";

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

function lyrics(): TextTimeline {
	const lane = createTextLane("Text 1");
	lane.clips = [createTextClip(0, 2, "one"), createTextClip(2, 4, "two")];
	return { ...EMPTY_TEXT_TIMELINE, lanes: [lane] };
}

const clips = (t: TextTimeline) => t.lanes.flatMap((l) => l.clips);
const enabledIds = (c: TextClip) =>
	c.effects.filter((e) => e.enabled).map((e) => e.defId);

describe("text chain gestures", () => {
	test("fill, roll and clear keep each clip's words", () => {
		const timeline = lyrics();
		const ids = new Set(clips(timeline).map((c) => c.id));
		const filled = fillTextClipsFromPreset(timeline, ids, PRESET);
		const rolled = rollTextClips(filled, ids, OPTIONS);
		const cleared = clearTextClips(rolled, ids);
		for (const t of [filled, rolled, cleared]) {
			expect(clips(t).map((c) => c.text)).toEqual(["one", "two"]);
		}
	});

	test("reach only the clips asked for", () => {
		const timeline = lyrics();
		const [first, second] = clips(timeline);
		const next = fillTextClipsFromPreset(timeline, new Set([first.id]), PRESET);
		expect(clips(next)[0].presetName).toBe("crunch");
		expect(clips(next)[1]).toBe(second);
	});

	test("a roll turns effects on and drops the preset", () => {
		const timeline = lyrics();
		const ids = new Set([clips(timeline)[0].id]);
		const filled = fillTextClipsFromPreset(timeline, ids, PRESET);
		const [rolled] = clips(rollTextClips(filled, ids, OPTIONS));
		expect(rolled.label).toBe("mosh");
		expect(rolled.presetName).toBeUndefined();
		expect(enabledIds(rolled).length).toBeGreaterThan(0);
	});

	test("switching back to static names a hand-built chain", () => {
		const timeline = lyrics();
		const ids = new Set([clips(timeline)[0].id]);
		const auto = setTextClipsMode(timeline, ids, "interval", 0.5);
		expect(clips(auto)[0]).toMatchObject({ mode: "interval", label: "auto" });
		const [still] = clips(setTextClipsMode(auto, ids, "static"));
		expect(still.mode).toBe("static");
		expect(still.label).toBe("clean");
	});

	test("restore puts a clip back on an earlier mosh", () => {
		const timeline = lyrics();
		const [clip] = clips(timeline);
		const before = chainClipMoshSnapshot(clip);
		const rolled = rollTextClips(timeline, new Set([clip.id]), OPTIONS);
		const [restored] = clips(restoreTextClipMosh(rolled, clip.id, before));
		expect(enabledIds(restored)).toEqual([]);
		expect(restored.text).toBe("one");
	});
});

describe("syncTextClipsToPreset", () => {
	const updated: Preset = {
		name: "crunch",
		effects: [{ defId: "mirror", enabled: true, values: {} }],
	};

	test("refreshes untouched clips filled from the preset", () => {
		const timeline = lyrics();
		const ids = new Set(clips(timeline).map((c) => c.id));
		const filled = fillTextClipsFromPreset(timeline, ids, PRESET);
		const edited = updateTextClips(
			filled,
			new Set([clips(filled)[1].id]),
			(c) => ({ ...c, modified: true }),
		);
		const [synced, kept] = clips(syncTextClipsToPreset(edited, updated));
		expect(enabledIds(synced)).toEqual(["mirror"]);
		expect(enabledIds(kept)).toEqual(["pixelate"]);
	});
});

describe("applyBpmToTextClips", () => {
	function spaced(intervalSec: number, intervalBeats?: number) {
		const lane = createTextLane("Text 1");
		lane.clips = [
			{ ...createTextClip(0, 4, "hi"), intervalSec, intervalBeats },
		];
		return { ...EMPTY_TEXT_TIMELINE, lanes: [lane] };
	}

	test("retimes a clip spaced in beats", () => {
		expect(clips(applyBpmToTextClips(spaced(0.5, 1), 60))[0].intervalSec).toBe(
			1,
		);
	});

	test("hands back the same timeline when nothing moves", () => {
		for (const timeline of [spaced(1, 1), spaced(0.3)]) {
			expect(applyBpmToTextClips(timeline, 60)).toBe(timeline);
		}
		const beats = spaced(0.5, 1);
		expect(applyBpmToTextClips(beats, 0)).toBe(beats);
	});
});
