import { describe, expect, test } from "bun:test";
import type { Preset } from "../effects";
import {
	createMediaClip,
	createMediaLane,
	EMPTY_MEDIA_TIMELINE,
	type MediaClip,
	type MediaLane,
	type MediaTimeline,
} from "../media/types";
import {
	createTextClip,
	createTextLane,
	EMPTY_TEXT_TIMELINE,
	type TextTimeline,
} from "../text/types";
import { ChainTimelineState } from "./chain-timeline-state.svelte";
import type { MoshOptions } from "./mosh";
import { mediaTimelineOps, textTimelineOps } from "./timeline-ops";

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
	effects: [{ defId: "pixelate", enabled: true, values: { size: 8 } }],
};

function setup() {
	const a = createMediaLane("Media 1", "src-a", 0);
	a.clips = [createMediaClip(0, 4), createMediaClip(4, 8)];
	const b = createMediaLane("Media 2", "src-b", 1);
	b.clips = [createMediaClip(0, 8)];
	const timeline: MediaTimeline = { ...EMPTY_MEDIA_TIMELINE, lanes: [a, b] };
	const host = { sets: 0, rolls: 0 };
	const state = new ChainTimelineState(
		timeline,
		mediaTimelineOps(() => false),
		{
			moshOptions: () => OPTIONS,
			rollAlive: (roll) => {
				host.rolls++;
				roll();
			},
			onSet: () => host.sets++,
		},
	);
	const [a1, a2] = a.clips;
	const [b1] = b.clips;
	return { state, host, a1, a2, b1, a, b };
}

type State = ReturnType<typeof setup>["state"];

const clip = (state: State, id: string): MediaClip =>
	state.clipsById(new Set([id]))[0];
const lane = (state: State, id: string): MediaLane =>
	state.timeline.lanes.find((l) => l.id === id)!;
const enabledIds = (c: MediaClip) =>
	c.effects.filter((e) => e.enabled).map((e) => e.defId);
const pixelSize = (c: MediaClip) =>
	c.effects.find((e) => e.defId === "pixelate")!.values.size;

function select(state: State, ...ids: string[]) {
	state.selectedClipId = ids[0];
	state.selectedClipIds = ids;
}

function undo(state: State) {
	state.timeline = state.history.undo(state.timeline)!;
}

/** The chain panel's edit: snapshot, then hand back the changed clip. */
function editSelected(state: State, change: (c: MediaClip) => MediaClip) {
	state.beforeClipEdit();
	state.updateClip(change({ ...state.selectedClip! }));
}

const withSize = (size: number) => (c: MediaClip) => ({
	...c,
	modified: true,
	effects: c.effects.map((e) =>
		e.defId === "pixelate" ? { ...e, values: { ...e.values, size } } : e,
	),
});

describe("ChainTimelineState gestures", () => {
	test("a preset, a mode change and a clear are each one undo step", () => {
		const { state, a1 } = setup();
		state.applyPreset([a1.id], PRESET);
		state.modeChange([a1.id], "interval", 0.5);
		state.clear([a1.id]);
		expect(clip(state, a1.id).presetName).toBeUndefined();
		undo(state);
		expect(clip(state, a1.id).mode).toBe("interval");
		undo(state);
		expect(clip(state, a1.id)).toMatchObject({
			mode: "static",
			presetName: "crunch",
		});
		undo(state);
		expect(enabledIds(clip(state, a1.id))).toEqual([]);
		expect(state.history.canUndo).toBe(false);
	});

	test("a roll goes through the host and Ctrl+Z takes it back", () => {
		const { state, host, a1 } = setup();
		state.moshes.roll([a1.id]);
		expect(host.rolls).toBe(1);
		expect(enabledIds(clip(state, a1.id)).length).toBeGreaterThan(0);
		undo(state);
		expect(enabledIds(clip(state, a1.id))).toEqual([]);
	});

	test("stepping back through moshes is an undo step too", () => {
		const { state, a1 } = setup();
		state.moshes.roll([a1.id]);
		const firstMosh = enabledIds(clip(state, a1.id));
		state.moshes.roll([a1.id]);
		state.moshes.back(a1.id);
		expect(enabledIds(clip(state, a1.id))).toEqual(firstMosh);
		const rolledTwice = state.history.previous!;
		undo(state);
		expect(state.timeline).toEqual(rolledTwice);
	});

	test("set replaces the timeline and tells the host", () => {
		const { state, host } = setup();
		state.set({ ...EMPTY_MEDIA_TIMELINE, lanes: [] });
		expect(state.timeline.lanes).toEqual([]);
		expect(host.sets).toBe(1);
	});

	test("adopt starts over with no selection and nothing to undo", () => {
		const { state, a1 } = setup();
		select(state, a1.id);
		state.clear([a1.id]);
		state.adopt({ ...EMPTY_MEDIA_TIMELINE, lanes: [] });
		expect(state.selectedClipId).toBeNull();
		expect(state.history.canUndo).toBe(false);
	});
});

describe("ChainTimelineState selection", () => {
	test("finds the selected clip and its lane", () => {
		const { state, a, a2 } = setup();
		select(state, a2.id);
		expect(state.selectedClip?.id).toBe(a2.id);
		expect(state.selectedLane?.id).toBe(a.id);
		expect(state.selectionNote).toBeNull();
		expect(state.chainNote).toBeNull();
	});

	test("lists each selected lane once", () => {
		const { state, a, b, a1, a2, b1 } = setup();
		select(state, a1.id, a2.id, b1.id);
		expect(state.selectedLaneIds).toEqual([a.id, b.id]);
		expect(state.selectionNote).toContain("all 3 selected clips");
	});

	test("says when the selected clips run different effects", () => {
		const { state, a1, b1 } = setup();
		state.applyPreset([a1.id], PRESET);
		select(state, a1.id, b1.id);
		expect(state.chainNote).toContain("only change this one");
	});
});

describe("ChainTimelineState edits", () => {
	test("a single clip's edit reaches only that clip", () => {
		const { state, a1, a2 } = setup();
		state.applyPreset([a1.id, a2.id], PRESET);
		select(state, a1.id);
		editSelected(state, withSize(30));
		expect(pixelSize(clip(state, a1.id))).toBe(30);
		expect(pixelSize(clip(state, a2.id))).toBe(8);
	});

	test("a chain edit reaches selected clips running the same effects", () => {
		const { state, a1, b1 } = setup();
		state.applyPreset([a1.id, b1.id], PRESET);
		select(state, a1.id, b1.id);
		editSelected(state, withSize(30));
		expect(pixelSize(clip(state, b1.id))).toBe(30);
		expect(clip(state, b1.id).modified).toBe(true);
		undo(state);
		expect(pixelSize(clip(state, a1.id))).toBe(8);
		expect(pixelSize(clip(state, b1.id))).toBe(8);
	});

	test("a chain edit stays on the primary clip when the effects differ", () => {
		const { state, a1, b1 } = setup();
		state.applyPreset([a1.id], PRESET);
		select(state, a1.id, b1.id);
		editSelected(state, withSize(30));
		expect(pixelSize(clip(state, a1.id))).toBe(30);
		expect(enabledIds(clip(state, b1.id))).toEqual([]);
	});

	test("a fade reaches every selected clip whatever its effects", () => {
		const { state, a1, b1 } = setup();
		state.applyPreset([a1.id], PRESET);
		select(state, a1.id, b1.id);
		editSelected(state, (c) => ({ ...c, fadeInSec: 0.5 }));
		expect(clip(state, b1.id).fadeInSec).toBe(0.5);
		expect(enabledIds(clip(state, b1.id))).toEqual([]);
	});

	test("media, start and speed stay per clip", () => {
		const { state, a1, b1 } = setup();
		select(state, a1.id, b1.id);
		editSelected(state, (c) => ({ ...c, sourceStart: 3, sourceId: "src-c" }));
		expect(clip(state, b1.id).sourceStart).toBe(0);
		expect(clip(state, b1.id).sourceId).toBeUndefined();
	});

	test("a lane edit reaches every lane in the selection", () => {
		const { state, a, b, a1, b1 } = setup();
		select(state, a1.id, b1.id);
		const before = lane(state, a.id);
		state.updateLane({ ...before, style: { ...before.style, opacity: 0.4 } });
		expect(lane(state, b.id).style.opacity).toBe(0.4);
	});

	test("a lane edit stays on its lane without a multi-lane selection", () => {
		const { state, a, b, a1 } = setup();
		select(state, a1.id);
		const before = lane(state, a.id);
		state.updateLane({ ...before, style: { ...before.style, opacity: 0.4 } });
		expect(lane(state, a.id).style.opacity).toBe(0.4);
		expect(lane(state, b.id).style.opacity).toBe(1);
	});

	test("All links needs at least two clips selected", () => {
		const { state, a1 } = setup();
		select(state, a1.id);
		const before = state.timeline;
		state.setClipsBand("low");
		expect(state.timeline).toBe(before);
	});
});

describe("textTimelineOps", () => {
	test("a text selection note says each clip keeps its words", () => {
		const lane = createTextLane("Text 1");
		lane.clips = [createTextClip(0, 2, "one"), createTextClip(2, 4, "two")];
		const timeline: TextTimeline = { ...EMPTY_TEXT_TIMELINE, lanes: [lane] };
		const state = new ChainTimelineState(timeline, textTimelineOps, {
			moshOptions: () => OPTIONS,
			rollAlive: (roll) => roll(),
		});
		state.selectedClipId = lane.clips[0].id;
		state.selectedClipIds = lane.clips.map((c) => c.id);
		expect(state.selectionNote).toContain("Each keeps its own text");
		state.moshes.roll(state.selectedClipIds);
		expect(state.timeline.lanes[0].clips.map((c) => c.text)).toEqual([
			"one",
			"two",
		]);
	});
});
