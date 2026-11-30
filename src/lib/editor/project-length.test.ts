import { describe, expect, test } from "bun:test";
import type { createSpanHistory } from "../audio/span-history.svelte";
import { createMediaClip, createMediaLane } from "../media/types";
import { createAudioClip, createAudioLane } from "../mix/types";
import { createTextClip, createTextLane } from "../text/types";
import { fakeMixer, laneStates } from "../testing/lane-states";
import { createSnapshotHistory } from "../timeline/snapshot-history.svelte";
import { asOneEdit } from "./edit-clock";
import { createFxClip, createFxLane } from "./fx-lanes";
import { createProjectLength } from "./project-length";

/** 20 s project: media 0–12 and 12–18, audio 5–15, text 8–20, fx 0–20. */
function setup() {
	const mediaLane = createMediaLane("Media 1", "src-a");
	mediaLane.clips = [createMediaClip(0, 12), createMediaClip(12, 18)];
	const audioLane = createAudioLane("Audio 1");
	audioLane.clips = [createAudioClip(5, 15, "song")];
	const textLane = createTextLane("Text 1");
	textLane.clips = [createTextClip(8, 20, "hi")];
	const fxLane = createFxLane("FX 1");
	fxLane.clips = [createFxClip(0, 20)];
	const { media, text, fx } = laneStates({
		media: [mediaLane],
		audio: [audioLane],
		text: [textLane],
		fx: [fxLane],
	});

	const mixer = fakeMixer(20);
	const lengthHistory = createSnapshotHistory<number>();
	const spans: { start: number; end: number }[] = [];
	let repeat: { start: number; end: number } | null = null;
	const counts = { pauses: 0 };
	const length = createProjectLength({
		media,
		text,
		fx,
		mixer: mixer.asMixer(),
		lengthHistory,
		spanHistory: {
			pushMoved: (span: { start: number; end: number }) => spans.push(span),
		} as unknown as ReturnType<typeof createSpanHistory>,
		pause: () => counts.pauses++,
		repeatSpan: () => repeat,
		setRepeatSpan: (s) => (repeat = s),
	});
	const mediaTimeline = () => media.timeline;
	return {
		length,
		media,
		mediaTimeline,
		text,
		fx,
		mixer,
		lengthHistory,
		spans,
		counts,
		setRepeat: (s: typeof repeat) => (repeat = s),
		getRepeat: () => repeat,
	};
}

type Setup = ReturnType<typeof setup>;
const spansOf = (clips: { start: number; end: number }[]) =>
	clips.map((c) => [c.start, c.end]);
const mediaSpans = (s: Setup) => spansOf(s.mediaTimeline().lanes[0].clips);
const audioSpans = (s: Setup) =>
	spansOf(s.mediaTimeline().audioLanes![0].clips);
const textSpans = (s: Setup) => spansOf(s.text.timeline.lanes[0].clips);
const fxSpans = (s: Setup) => spansOf(s.fx.lanes[0].clips);

describe("setProjectLength", () => {
	test("shortening cuts straddling clips back and keeps clips past the end", () => {
		const s = setup();
		s.length.setProjectLength(14);
		expect(mediaSpans(s)).toEqual([
			[0, 12],
			[12, 14],
		]);
		expect(audioSpans(s)).toEqual([[5, 14]]);
		expect(textSpans(s)).toEqual([[8, 14]]);
		expect(fxSpans(s)).toEqual([[0, 14]]);
		expect(s.mixer.duration).toBe(14);

		s.length.setProjectLength(4);
		expect(mediaSpans(s)).toEqual([
			[0, 4],
			[12, 14],
		]);
	});

	test("is one undo step across every stack it trims", () => {
		const s = setup();
		s.length.setProjectLength(14);
		const seq = s.lengthHistory.undoSeq;
		expect(s.media.history.undoSeq).toBe(seq);
		expect(s.text.history.undoSeq).toBe(seq);
		expect(s.fx.history.undoSeq).toBe(seq);
		expect(s.lengthHistory.previous).toBe(20);
	});

	test("leaves stacks it doesn't trim alone", () => {
		const s = setup();
		s.length.setProjectLength(19);
		expect(s.media.history.canUndo).toBe(false);
		expect(s.text.history.canUndo).toBe(true);
	});

	test("lengthening only moves the length", () => {
		const s = setup();
		s.length.setProjectLength(30);
		expect(s.mixer.duration).toBe(30);
		expect(s.mixer.spanEnd).toBe(30);
		expect(s.lengthHistory.previous).toBe(20);
		expect(s.media.history.canUndo).toBe(false);
		expect(s.spans).toEqual([{ start: 0, end: 20 }]);
	});

	test("pauses, keeps at least a second and skips a no-op", () => {
		const s = setup();
		s.length.setProjectLength(20);
		expect(s.lengthHistory.canUndo).toBe(false);
		expect(s.counts.pauses).toBe(1);
		s.length.setProjectLength(-3);
		expect(s.mixer.duration).toBe(1);
	});

	test("joins the edit it is called under instead of pushing again", () => {
		const s = setup();
		asOneEdit(() => {
			s.media.pushHistory();
			s.length.setProjectLength(14);
		});
		s.media.timeline = s.media.history.undo(s.media.timeline)!;
		expect(s.media.history.canUndo).toBe(false);
		expect(mediaSpans(s)).toEqual([
			[0, 12],
			[12, 18],
		]);
	});
});

describe("growProjectTo", () => {
	test("a drag past the end is one length step however far it goes", () => {
		const s = setup();
		s.length.growProjectTo(22);
		s.length.growProjectTo(25);
		s.length.growProjectTo(28);
		expect(s.mixer.duration).toBe(28);
		const back = s.lengthHistory.undo(s.mixer.duration);
		expect(back).toBe(20);
		expect(s.lengthHistory.canUndo).toBe(false);
	});

	test("shares the stamp of the drag it grows under", () => {
		const s = setup();
		asOneEdit(() => {
			s.media.pushHistory();
			s.length.growProjectTo(25);
			s.length.growProjectTo(26);
		});
		expect(s.lengthHistory.undoSeq).toBe(s.media.history.undoSeq);
		expect(s.lengthHistory.previous).toBe(20);
	});
});

describe("growProjectFront", () => {
	test("shifts every clip and lengthens the project by the same amount", () => {
		const s = setup();
		asOneEdit(() => s.length.growProjectFront(3));
		expect(mediaSpans(s)).toEqual([
			[3, 15],
			[15, 21],
		]);
		expect(audioSpans(s)).toEqual([[8, 18]]);
		expect(textSpans(s)).toEqual([[11, 23]]);
		expect(fxSpans(s)).toEqual([[3, 23]]);
		expect(s.mixer.duration).toBe(23);
	});

	test("is one undo step across every stack", () => {
		const s = setup();
		asOneEdit(() => s.length.growProjectFront(3));
		const seq = s.lengthHistory.undoSeq;
		for (const h of [s.media.history, s.text.history, s.fx.history]) {
			expect(h.undoSeq).toBe(seq);
		}
	});

	test("a whole-project span keeps covering the whole project", () => {
		const s = setup();
		s.length.growProjectFront(5);
		expect([s.mixer.spanStart, s.mixer.spanEnd]).toEqual([0, 25]);
	});

	test("the playhead, a partial span and the repeat keep their place", () => {
		const s = setup();
		s.mixer.spanStart = 4;
		s.mixer.spanEnd = 10;
		s.mixer.currentTime = 6;
		s.setRepeat({ start: 2, end: 8 });
		s.length.growProjectFront(5);
		expect([s.mixer.spanStart, s.mixer.spanEnd]).toEqual([9, 15]);
		expect(s.mixer.currentTime).toBe(11);
		expect(s.getRepeat()).toEqual({ start: 7, end: 13 });
		expect(s.spans).toEqual([{ start: 4, end: 10 }]);
	});

	test("taking time back out clamps the playhead and span at zero", () => {
		const s = setup();
		s.mixer.spanStart = 1;
		s.mixer.spanEnd = 10;
		s.mixer.currentTime = 1;
		s.length.growProjectFront(-2);
		expect(s.mixer.duration).toBe(18);
		expect(s.mixer.spanStart).toBe(0);
		expect(s.mixer.spanEnd).toBe(8);
		expect(s.mixer.currentTime).toBe(0);
	});
});
