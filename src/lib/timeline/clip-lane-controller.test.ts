import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { markCopied } from "../editor/copy-stamp";
import { TimelineStackState } from "../editor/timeline-stack.svelte";
import { pushModalKeyboard } from "../modal-keyboard";
import { FakeInput, installFakeDom } from "../testing/fake-dom";
import {
	createTextClip,
	createTextLane,
	splitTextClipAt,
	type TextClip,
	type TextLane,
} from "../text/types";
import {
	ClipLaneController,
	type ClipLaneHost,
} from "./clip-lane-controller.svelte";

let removeFakeDom = () => {};
const global = globalThis as Record<string, unknown>;
beforeAll(() => {
	removeFakeDom = installFakeDom();
	global.ResizeObserver = class {
		observe() {}
		disconnect() {}
	};
	// Drags ease the view; frames never come, which is all these tests need.
	global.requestAnimationFrame = () => 0;
	global.cancelAnimationFrame = () => {};
	// Where a drag listens for its release.
	global.window = { addEventListener() {}, removeEventListener() {} };
});
afterAll(() => {
	removeFakeDom();
	delete global.ResizeObserver;
	delete global.requestAnimationFrame;
	delete global.cancelAnimationFrame;
	delete global.window;
});

/** Two text lanes over a 10 s project: A holds 0–2 and 4–6, B holds 1–5. */
function setup() {
	const a = createTextLane("A");
	a.clips = [createTextClip(0, 2, "a1"), createTextClip(4, 6, "a2")];
	const b = createTextLane("B");
	b.clips = [createTextClip(1, 5, "b1")];
	let laneList = [a, b];
	const log = { edits: 0, selectOnly: 0, copies: 0, pastes: 0 };
	const host: ClipLaneHost<TextClip, TextLane> = {
		kind: "text",
		defaultClipLength: 3,
		get lanes() {
			return laneList;
		},
		setLanes: (next) => (laneList = next),
		onBeforeEdit: () => log.edits++,
		selectedClipId: null,
		selectedClipIds: [],
		createClip: (start, end) => createTextClip(start, end, "new"),
		splitClipAt: splitTextClipAt,
		onSelectOnly: () => log.selectOnly++,
		copy: () => {
			log.copies++;
			return true;
		},
		paste: () => {
			log.pastes++;
			return true;
		},
	};
	const stack = new TimelineStackState(
		() => 10,
		() => 0,
	);
	const lanes = new ClipLaneController(host, stack);
	const [a1, a2] = a.clips;
	const [b1] = b.clips;
	return {
		host,
		lanes,
		log,
		ids: { a: a.id, b: b.id, a1: a1.id, a2: a2.id, b1: b1.id },
	};
}

type Setup = ReturnType<typeof setup>;
const spans = (s: Setup, laneId: string) =>
	s.host.lanes.find((l) => l.id === laneId)!.clips.map((c) => [c.start, c.end]);

function select(s: Setup, ...ids: string[]) {
	s.host.selectedClipId = ids[0];
	s.host.selectedClipIds = ids;
}

function key(
	s: Setup,
	k: string,
	opts: { ctrl?: boolean; target?: unknown } = {},
) {
	let prevented = false;
	s.lanes.onKeyDown({
		key: k,
		ctrlKey: !!opts.ctrl,
		metaKey: false,
		target: opts.target ?? null,
		preventDefault: () => (prevented = true),
		stopPropagation: () => {},
	} as unknown as KeyboardEvent);
	return prevented;
}

describe("ClipLaneController selection", () => {
	test("picking one clip narrows the selection to it", () => {
		const s = setup();
		select(s, s.ids.a1, s.ids.b1);
		s.lanes.selectOnly(s.ids.a2);
		expect(s.host.selectedClipIds).toEqual([s.ids.a2]);
		expect(s.log.selectOnly).toBe(1);
	});

	test("lists the selected clips across lanes", () => {
		const s = setup();
		select(s, s.ids.b1, s.ids.a2);
		expect(s.lanes.selectedClips.map((c) => c.text)).toEqual(["a2", "b1"]);
	});

	test("drops ids whose clips are gone, and the rest when the primary goes", () => {
		const s = setup();
		select(s, s.ids.a1, s.ids.a2, s.ids.b1);
		s.host.setLanes(
			s.host.lanes.map((l) => ({
				...l,
				clips: l.clips.filter((c) => c.id !== s.ids.a2),
			})),
		);
		s.lanes.syncSelection();
		expect(s.host.selectedClipIds).toEqual([s.ids.a1, s.ids.b1]);
		s.host.selectedClipId = "gone";
		s.lanes.syncSelection();
		expect(s.host.selectedClipIds).toEqual([]);
	});

	test("a primary picked from outside becomes the whole selection", () => {
		const s = setup();
		select(s, s.ids.a1, s.ids.b1);
		s.host.selectedClipId = s.ids.a2;
		s.lanes.syncSelection();
		expect(s.host.selectedClipIds).toEqual([s.ids.a2]);
	});
});

describe("ClipLaneController adding clips", () => {
	test("a click in a gap adds a clip there, as long as the gap allows", () => {
		const s = setup();
		s.lanes.addClipAt(s.ids.a, 2.5);
		expect(spans(s, s.ids.a)).toEqual([
			[0, 2],
			[2.5, 4],
			[4, 6],
		]);
		expect(s.host.selectedClipIds).toHaveLength(1);
		expect(s.log.edits).toBe(1);
	});

	test("a click near a gap's end starts the clip early enough to hold", () => {
		const s = setup();
		s.lanes.addClipAt(s.ids.a, 9.99);
		const [start, end] = spans(s, s.ids.a).at(-1)!;
		expect(end).toBe(10);
		expect(start).toBeLessThan(10);
	});

	test("a click on a clip adds nothing", () => {
		const s = setup();
		s.lanes.addClipAt(s.ids.a, 1);
		expect(spans(s, s.ids.a)).toHaveLength(2);
		expect(s.log.edits).toBe(0);
	});

	test("opening an empty lane gives it a full-length clip", () => {
		const s = setup();
		const empty = createTextLane("C");
		s.host.setLanes([...s.host.lanes, empty]);
		s.lanes.openLane(empty);
		expect(spans(s, empty.id)).toEqual([[0, 10]]);
	});

	test("opening a lane with clips picks its first", () => {
		const s = setup();
		const lane = s.host.lanes[0];
		s.lanes.openLane({ ...lane, clips: [...lane.clips].reverse() });
		expect(s.host.selectedClipId).toBe(s.ids.a1);
		expect(s.log.edits).toBe(0);
	});
});

describe("ClipLaneController split and delete", () => {
	test("S cuts the clip under the time in two and clears the selection", () => {
		const s = setup();
		select(s, s.ids.b1);
		s.lanes.splitAt(s.ids.b, 3);
		expect(spans(s, s.ids.b)).toEqual([
			[1, 3],
			[3, 5],
		]);
		expect(s.host.selectedClipId).toBeNull();
	});

	test("a split outside every clip records nothing", () => {
		const s = setup();
		s.lanes.splitAt(s.ids.a, 3);
		expect(s.log.edits).toBe(0);
	});

	test("deleting the selection spans lanes and is one edit", () => {
		const s = setup();
		select(s, s.ids.a1, s.ids.b1);
		s.lanes.deleteSelection();
		expect(spans(s, s.ids.a)).toEqual([[4, 6]]);
		expect(spans(s, s.ids.b)).toEqual([]);
		expect(s.log.edits).toBe(1);
		expect(s.host.selectedClipIds).toEqual([]);
	});

	test("an empty lane goes at once, one with clips asks first", () => {
		const s = setup();
		const empty = createTextLane("C");
		s.host.setLanes([...s.host.lanes, empty]);
		s.lanes.requestDeleteLane(empty);
		expect(s.host.lanes).toHaveLength(2);
		s.lanes.requestDeleteLane(s.host.lanes[0]);
		expect(s.lanes.lanePendingDelete?.id).toBe(s.ids.a);
		expect(s.host.lanes).toHaveLength(2);
		s.lanes.deleteLane(s.ids.a);
		expect(s.lanes.lanePendingDelete).toBeNull();
		expect(s.host.lanes.map((l) => l.name)).toEqual(["B"]);
	});
});

describe("ClipLaneController keyboard", () => {
	test("Delete and Backspace remove the selected clips", () => {
		for (const k of ["Delete", "Backspace"]) {
			const s = setup();
			select(s, s.ids.a2);
			expect(key(s, k)).toBe(true);
			expect(spans(s, s.ids.a)).toEqual([[0, 2]]);
		}
	});

	test("Delete with nothing selected leaves the key to others", () => {
		const s = setup();
		expect(key(s, "Delete")).toBe(false);
		expect(s.log.edits).toBe(0);
	});

	test("Escape deselects, and passes through when there's nothing to drop", () => {
		const s = setup();
		select(s, s.ids.a1);
		expect(key(s, "Escape")).toBe(true);
		expect(s.host.selectedClipIds).toEqual([]);
		expect(key(s, "Escape")).toBe(false);
	});

	test("Ctrl+C and Ctrl+V go to the lane's own copy and paste", () => {
		const s = setup();
		// Newest copy wins: keys copied before this one mustn't take the paste.
		markCopied();
		expect(key(s, "c", { ctrl: true })).toBe(true);
		expect(key(s, "v", { ctrl: true })).toBe(true);
		expect(s.log).toMatchObject({ copies: 1, pastes: 1 });
	});

	test("a text field or an open overlay keeps the keys", () => {
		const s = setup();
		select(s, s.ids.a1);
		key(s, "Delete", { target: new FakeInput("text") });
		const release = pushModalKeyboard();
		try {
			key(s, "Delete");
		} finally {
			release();
		}
		expect(spans(s, s.ids.a)).toHaveLength(2);
	});
});

const pointer = (x: number, buttons = 1, shiftKey = false) =>
	({
		button: 0,
		buttons,
		clientX: x,
		clientY: 0,
		pointerId: 1,
		ctrlKey: false,
		metaKey: false,
		shiftKey,
		altKey: false,
		currentTarget: { setPointerCapture() {}, releasePointerCapture() {} },
		stopPropagation() {},
		preventDefault() {},
	}) as unknown as PointerEvent;

describe("ClipLaneController shift-click", () => {
	test("on an edge handle extends the selection, trimming nothing", () => {
		const s = setup();
		s.lanes.stack.laneIdsBetween = () => [s.ids.a, s.ids.b];
		select(s, s.ids.a1);
		s.lanes.onClipPointerDown(pointer(10, 1, true), s.ids.a, s.ids.a2, "end");
		expect(s.lanes.drag).toBeNull();
		s.lanes.onPointerUp(pointer(10, 0, true));
		expect(s.host.selectedClipIds).toEqual([s.ids.a1, s.ids.a2]);
		expect(spans(s, s.ids.a)).toEqual([
			[0, 2],
			[4, 6],
		]);
	});
});

describe("ClipLaneController Esc mid-drag", () => {
	function dragWithUndo() {
		const s = setup();
		let undos = 0;
		s.lanes.stack.undoLatest = () => undos++;
		s.lanes.onClipPointerDown(pointer(10), s.ids.a, s.ids.a1, "move");
		return { s, undos: () => undos };
	}

	test("takes a moved drag back through undo", () => {
		const { s, undos } = dragWithUndo();
		s.lanes.onPointerMove(pointer(40));
		expect(key(s, "Escape")).toBe(true);
		expect(s.lanes.drag).toBeNull();
		expect(undos()).toBe(1);
		expect(s.lanes.stack.dragReadout).toBeNull();
	});

	test("a press that hasn't moved just lets go, with nothing to undo", () => {
		const { s, undos } = dragWithUndo();
		key(s, "Escape");
		expect(s.lanes.drag).toBeNull();
		expect(undos()).toBe(0);
	});
});
