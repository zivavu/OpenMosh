import { describe, expect, test } from "bun:test";
import {
	createMediaClip,
	createMediaLane,
	MAX_MEDIA_LANES,
} from "../media/types";
import { createTextLane } from "../text/types";
import { laneStates } from "../testing/lane-states";
import { createFxLane } from "./fx-lanes";
import { LayerStack } from "./layer-stack.svelte";

/** Front first: text (z 3), media M2 (2), fx (1), media M1 (0). */
function setup() {
	const m1 = createMediaLane("M1", "src-a", 0);
	m1.clips = [createMediaClip(0, 4)];
	const m2 = createMediaLane("M2", "src-b", 2);
	const t = createTextLane("T", 3);
	const f = createFxLane("F", undefined, 1);
	const states = laneStates({ media: [m1, m2], text: [t], fx: [f] });
	let active: string | null = null;
	const revealed: string[] = [];
	const stack = new LayerStack({
		...states,
		activeLaneId: () => active,
		revealLane: (id) => revealed.push(id),
	});
	return {
		...states,
		stack,
		revealed,
		ids: { m1: m1.id, m2: m2.id, t: t.id, f: f.id },
		setActive: (id: string | null) => (active = id),
	};
}

type Setup = ReturnType<typeof setup>;
const names = (s: Setup) => s.stack.order.map((l) => l.name);

describe("LayerStack order", () => {
	test("runs front first across every kind of lane", () => {
		expect(names(setup())).toEqual(["T", "M2", "F", "M1"]);
	});

	test("a new lane goes just above the one last pressed, else on top", () => {
		const s = setup();
		expect(s.stack.newLaneZ()).toBe(4);
		s.setActive(s.ids.f);
		expect(s.stack.newLaneZ()).toBe(1.5);
		s.setActive(s.ids.t);
		expect(s.stack.newLaneZ()).toBe(4);
	});
});

describe("LayerStack reorder", () => {
	test("moving a lane restacks the lanes it passes, whatever holds them", () => {
		const s = setup();
		s.stack.reorder(s.ids.m1, 0);
		expect(names(s)).toEqual(["M1", "T", "M2", "F"]);
	});

	test("records the move on every stack under one stamp", () => {
		const s = setup();
		s.stack.reorder(s.ids.f, 1);
		expect(names(s)).toEqual(["T", "F", "M2", "M1"]);
		const seq = s.fx.history.undoSeq;
		expect(s.media.history.undoSeq).toBe(seq);
		expect(s.text.history.undoSeq).toBe(seq);
	});

	test("leaves a stack with no lanes alone", () => {
		const m1 = createMediaLane("M1", null, 0);
		const m2 = createMediaLane("M2", null, 1);
		const states = laneStates({ media: [m1, m2] });
		const stack = new LayerStack({
			...states,
			activeLaneId: () => null,
			revealLane: () => {},
		});
		stack.reorder(m1.id, 0);
		expect(stack.order.map((l) => l.name)).toEqual(["M1", "M2"]);
		expect(states.text.history.canUndo).toBe(false);
		expect(states.fx.history.canUndo).toBe(false);
	});

	test("undoing each stack it touched puts the order back", () => {
		const s = setup();
		s.stack.reorder(s.ids.m1, 0);
		s.media.timeline = s.media.history.undo(s.media.timeline)!;
		s.fx.lanes = s.fx.history.undo(s.fx.lanes)!;
		s.text.timeline = s.text.history.undo(s.text.timeline)!;
		expect(names(s)).toEqual(["T", "M2", "F", "M1"]);
	});

	test("a drop where the lane already sits records nothing", () => {
		const s = setup();
		s.stack.reorder(s.ids.f, 2);
		s.stack.reorder("gone", 0);
		expect(s.media.history.canUndo).toBe(false);
		expect(s.fx.history.canUndo).toBe(false);
	});

	test("one drag is one undo step", () => {
		const s = setup();
		s.stack.reorder(s.ids.m1, 2, "drag");
		s.stack.reorder(s.ids.m1, 1, "drag");
		s.stack.reorder(s.ids.m1, 0, "drag");
		s.media.timeline = s.media.history.undo(s.media.timeline)!;
		expect(s.media.history.canUndo).toBe(false);
	});
});

describe("LayerStack copyMediaLane", () => {
	test("stacks the copy right above its lane and shows it", () => {
		const s = setup();
		s.stack.copyMediaLane(s.ids.m1);
		expect(names(s)).toEqual(["T", "M2", "F", "M1 copy", "M1"]);
		const copy = s.stack.order[3];
		expect(s.revealed).toEqual([copy.id]);
		const lane = s.media.timeline.lanes.find((l) => l.id === copy.id)!;
		expect(lane.clips).toHaveLength(1);
		expect(lane.clips[0].id).not.toBe(s.media.timeline.lanes[0].clips[0].id);
	});

	test("is one undo step", () => {
		const s = setup();
		s.stack.copyMediaLane(s.ids.m1);
		s.media.timeline = s.media.history.undo(s.media.timeline)!;
		expect(s.media.history.canUndo).toBe(false);
		expect(s.media.timeline.lanes).toHaveLength(2);
	});

	test("does nothing at the lane cap or for a lane that's gone", () => {
		const s = setup();
		s.stack.copyMediaLane("gone");
		s.media.timeline = {
			...s.media.timeline,
			lanes: Array.from({ length: MAX_MEDIA_LANES }, (_, i) =>
				createMediaLane(`M${i}`, null, i),
			),
		};
		s.stack.copyMediaLane(s.media.timeline.lanes[0].id);
		expect(s.media.timeline.lanes).toHaveLength(MAX_MEDIA_LANES);
		expect(s.media.history.canUndo).toBe(false);
		expect(s.revealed).toEqual([]);
	});
});
