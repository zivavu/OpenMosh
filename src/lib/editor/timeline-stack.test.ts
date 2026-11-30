import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { asOneEdit, sharedEditSeq } from "./edit-clock";
import { TimelineStackState } from "./timeline-stack.svelte";

/** Bun has no frames or layout: frames run by hand at a chosen time, and lane widths
 * are set directly. */
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
function runFrames(now: number) {
	for (let i = 0; i < 50 && frames.size > 0; i++) {
		const pending = [...frames.values()];
		frames.clear();
		for (const cb of pending) cb(now);
	}
}
const global = globalThis as Record<string, unknown>;
beforeAll(() => {
	global.requestAnimationFrame = (cb: FrameRequestCallback) => {
		frames.set(++nextFrame, cb);
		return nextFrame;
	};
	global.cancelAnimationFrame = (id: number) => frames.delete(id);
	global.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
});
afterAll(() => {
	delete global.ResizeObserver;
	delete global.requestAnimationFrame;
	delete global.cancelAnimationFrame;
});

/** A 10 s project seen whole across 100 px: a pixel is 0.1 s, so snapping reaches 0.7 s. */
function setup() {
	const clock = { duration: 10, time: 0, seeks: [] as number[] };
	const stack = new TimelineStackState(
		() => clock.duration,
		() => clock.time,
		(t) => clock.seeks.push(t),
	);
	stack.vp.viewStart = 0;
	stack.vp.viewEnd = 10;
	stack.laneWidth = 100;
	const grows: number[] = [];
	return { stack, clock, grows };
}

/** The editor's growTo: the length follows, and every call is recorded. */
function growable(s: ReturnType<typeof setup>, maxLength = Infinity) {
	s.stack.maxLength = maxLength;
	s.stack.growTo = (length) => {
		s.grows.push(length);
		s.clock.duration = length;
	};
}

describe("TimelineStackState playhead", () => {
	test("seeking clamps to the project and stops following", () => {
		const { stack, clock } = setup();
		stack.seekTo(14);
		stack.seekTo(-2);
		expect(clock.seeks).toEqual([10, 0]);
		expect(stack.followPlayhead).toBe(false);
	});

	test("the start marker moves the clock with it, and playback returns there", () => {
		const { stack, clock } = setup();
		stack.seekStatic(3);
		expect(stack.staticTime).toBe(3);
		clock.time = 7;
		expect(stack.clockOffStart).toBe(true);
		stack.returnToStatic();
		expect(clock.seeks).toEqual([3, 3]);
	});

	test("D puts the start marker where playback is", () => {
		const { stack, clock } = setup();
		clock.time = 6;
		stack.markStartHere();
		expect(stack.staticTime).toBe(6);
		expect(stack.clockOffStart).toBe(false);
		expect(clock.seeks).toEqual([]);
	});

	test("a paste with the pointer off the lanes lands at the start marker", () => {
		const { stack } = setup();
		stack.seekStatic(4);
		stack.markLaneUsed("lane-1");
		expect(stack.pasteTarget()).toEqual({ time: 4, laneId: "lane-1" });
	});
});

describe("TimelineStackState lanes", () => {
	test("S splits on the lane last touched, while it can split", () => {
		const { stack } = setup();
		const cuts: number[] = [];
		const unregister = stack.registerSplitter("a", (t) => cuts.push(t));
		expect(stack.activeLaneSplitAt).toBeNull();
		stack.markLaneUsed("a");
		stack.activeLaneSplitAt?.(2);
		unregister();
		expect(stack.activeLaneSplitAt).toBeNull();
		expect(cuts).toEqual([2]);
	});

	test("repeats only the exact clips it was asked for", () => {
		const { stack } = setup();
		stack.repeatClipIds = ["a", "b"];
		expect(stack.isRepeating(["b", "a"])).toBe(true);
		expect(stack.isRepeating(["a"])).toBe(false);
		expect(stack.isRepeating([])).toBe(false);
	});
});

describe("TimelineStackState snapping", () => {
	test("an edge near a clip edge lands on it", () => {
		const { stack } = setup();
		stack.registerSnapSource("a", () => [{ time: 5, ownerId: "clip-a" }]);
		expect(stack.snapTime(4.5, new Set())).toBe(5);
		expect(stack.snapGuide).toBe(5);
		expect(stack.snapTime(4, new Set())).toBe(4);
		expect(stack.snapGuide).toBeNull();
	});

	test("never snaps to the clips being dragged", () => {
		const { stack } = setup();
		stack.registerSnapSource("a", () => [{ time: 5, ownerId: "clip-a" }]);
		expect(stack.snapTime(4.5, new Set(["clip-a"]))).toBe(4.5);
	});

	test("the project's ends and the start marker pull too", () => {
		const { stack } = setup();
		stack.staticTime = 3;
		expect(stack.snapTime(0.4, new Set())).toBe(0);
		expect(stack.snapTime(9.6, new Set())).toBe(10);
		expect(stack.snapTime(3.3, new Set())).toBe(3);
	});

	test("the pull is a fixed distance on screen, so zooming in narrows it", () => {
		const { stack } = setup();
		stack.registerSnapSource("a", () => [{ time: 5, ownerId: "clip-a" }]);
		stack.vp.viewStart = 4;
		stack.vp.viewEnd = 6;
		expect(stack.snapTime(4.5, new Set())).toBe(4.5);
		expect(stack.snapTime(4.9, new Set())).toBe(5);
	});

	test("Ctrl bypasses it", () => {
		const { stack } = setup();
		expect(stack.snapTime(0.4, new Set(), true)).toBe(0.4);
	});

	test("the beat grid pulls only once its beats are far enough apart", () => {
		const { stack } = setup();
		stack.bpm = 120;
		expect(stack.snapTime(5.3, new Set())).toBe(5.3);
		stack.bpm = 20;
		expect(stack.snapTime(5.7, new Set())).toBe(6);
	});

	test("keeps the guide only where an edge really landed", () => {
		const { stack } = setup();
		stack.registerSnapSource("a", () => [{ time: 5, ownerId: "clip-a" }]);
		stack.snapTime(4.5, new Set());
		stack.confirmSnap([4.8]);
		expect(stack.snapGuide).toBeNull();
	});
});

describe("TimelineStackState drag growth", () => {
	test("dragging past the end grows the project, and gives it back", () => {
		const s = setup();
		growable(s);
		s.stack.beginDrag();
		s.stack.reach(14);
		expect(s.clock.duration).toBe(14);
		s.stack.reach(6);
		expect(s.clock.duration).toBe(10);
		s.stack.reach(9);
		expect(s.grows).toEqual([14, 10]);
	});

	test("stops at the longest a project may be", () => {
		const s = setup();
		growable(s, 12);
		s.stack.beginDrag();
		s.stack.reach(20);
		expect(s.clock.duration).toBe(12);
		expect(s.stack.dragLimit).toBe(12);
	});

	test("a fixed-length project neither grows nor lets a clip past its end", () => {
		const s = setup();
		s.stack.beginDrag();
		s.stack.reach(20);
		expect(s.clock.duration).toBe(10);
		expect(s.stack.dragLimit).toBe(10);
	});

	test("growing joins the drag's own undo entry", () => {
		const s = setup();
		const stamps: (number | null)[] = [];
		s.stack.growTo = (length) => {
			stamps.push(sharedEditSeq());
			s.clock.duration = length;
		};
		s.stack.growFront = () => stamps.push(sharedEditSeq());
		s.stack.beginDrag();
		const seq = asOneEdit(() => {
			s.stack.markDragEdit();
			return sharedEditSeq();
		});
		s.stack.reach(12);
		s.stack.growFrontTo(1);
		expect(stamps).toEqual([seq, seq]);
	});

	test("time put before the start comes back out, but no further", () => {
		const s = setup();
		const fronts: number[] = [];
		s.stack.growFront = (by) => {
			fronts.push(by);
			s.clock.duration += by;
		};
		s.stack.beginDrag();
		s.stack.growFrontTo(3);
		expect(s.stack.frontGrowth).toBe(3);
		s.stack.growFrontTo(-5);
		expect(s.stack.frontGrowth).toBe(0);
		expect(fronts).toEqual([3, -3]);
		expect(s.clock.duration).toBe(10);
	});

	test("a drag that began on the whole project keeps it all in view", () => {
		const s = setup();
		growable(s);
		s.stack.beginDrag();
		s.stack.reach(16);
		expect([s.stack.vp.viewStart, s.stack.vp.viewEnd]).toEqual([0, 16]);
		s.stack.endDrag();
		expect(s.stack.dragging).toBe(false);
		runFrames(performance.now() + 1000);
		expect(s.stack.vp.viewEnd).toBe(16);
	});

	test("a zoomed-in drag scrolls rather than zooming out", () => {
		const s = setup();
		growable(s);
		s.stack.vp.viewStart = 2;
		s.stack.vp.viewEnd = 6;
		s.stack.beginDrag();
		s.stack.reach(16);
		expect([s.stack.vp.viewStart, s.stack.vp.viewEnd]).toEqual([2, 6]);
	});
});
