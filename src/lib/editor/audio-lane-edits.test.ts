import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "bun:test";
import type { createSpanHistory } from "../audio/span-history.svelte";
import { dismissToast, getToasts } from "../components/ui/toast.svelte";
import {
	createMediaClip,
	createMediaLane,
	MIN_CLIP_LENGTH,
} from "../media/types";
import {
	createAudioClip,
	createAudioLane,
	MAX_AUDIO_LANES,
	type AudioLane,
} from "../mix/types";
import type { SourceAudioBank } from "../mix/source-audio.svelte";
import { fakeMixer, laneStates } from "../testing/lane-states";
import { createSnapshotHistory } from "../timeline/snapshot-history.svelte";
import { createAudioLaneEdits } from "./audio-lane-edits";

const SONG = "track:song";

// Toasts are app-wide; one left up here would show in the next file's tests.
afterEach(() => {
	for (const t of [...getToasts()]) dismissToast(t.id);
});

/** A 10 s project: one backdrop clip filling it, and a video clip on its own lane. */
function setup(opts: { audio?: AudioLane[]; hasSong?: boolean } = {}) {
	const backdrop = createMediaLane("Backdrop", "img", 0);
	backdrop.clips = [createMediaClip(0, 10)];
	const video = createMediaLane("Video", "vid", 1);
	video.clips = [
		{ ...createMediaClip(2, 6, 1), gain: 0.5, fadeInSec: 0.25 },
		createMediaClip(6, 9, 0, "mute"),
	];
	const { media } = laneStates({
		media: [backdrop, video],
		audio: opts.audio ?? [],
	});
	const mixer = fakeMixer(10);
	const lengthHistory = createSnapshotHistory<number>();
	const selected: string[] = [];
	const loaded: string[] = [];
	const lengths: Record<string, number> = { [SONG]: 30, "track:short": 3 };
	let active: string | null = null;
	const edits = createAudioLaneEdits({
		media,
		mixer: mixer.asMixer(),
		bank: {
			load: async (id: string) =>
				id in lengths ? ({ duration: lengths[id] } as AudioBuffer) : null,
		} as unknown as SourceAudioBank,
		lengthHistory,
		spanHistory: {
			pushMoved: () => {},
		} as unknown as ReturnType<typeof createSpanHistory>,
		selectAudioClip: (id) => selected.push(id),
		hasVideoSound: (id) => id === "vid",
		edits: () => ({}),
		videoLengths: () => ({}),
		activeLaneId: () => active,
		hasSong: () => !!opts.hasSong,
		loadSong: async (id) => {
			loaded.push(id);
		},
	});
	return {
		edits,
		media,
		mixer,
		lengthHistory,
		selected,
		loaded,
		videoClips: video.clips,
		setActive: (id: string | null) => (active = id),
	};
}

type Setup = ReturnType<typeof setup>;
const audio = (s: Setup) => s.media.timeline.audioLanes ?? [];
const spans = (lane: AudioLane) =>
	lane.clips.map((c) => [c.start, c.end, c.sourceId]);
const lastToast = () => getToasts().at(-1)?.message;
const fullLanes = () =>
	Array.from({ length: MAX_AUDIO_LANES }, (_, i) =>
		createAudioLane(`Audio ${i + 1}`),
	);

describe("placeAudio", () => {
	test("the first song grows the project and stretches a backdrop that filled it", () => {
		const s = setup();
		s.edits.placeAudio(SONG, 30, 0, true);
		expect(s.mixer.duration).toBe(30);
		expect(s.media.timeline.lanes[0].clips[0].end).toBe(30);
		expect(s.media.timeline.lanes[1].clips.map((c) => c.end)).toEqual([6, 9]);
		expect(spans(audio(s)[0])).toEqual([[0, 30, SONG]]);
		expect(s.selected).toEqual([audio(s)[0].clips[0].id]);
	});

	test("growing is one undo step with the lane it adds", () => {
		const s = setup();
		s.edits.placeAudio(SONG, 30, 0, true);
		expect(s.lengthHistory.previous).toBe(10);
		expect(s.lengthHistory.undoSeq).toBe(s.media.history.undoSeq);
	});

	test("sound that doesn't drive is cut to the project", () => {
		const s = setup();
		s.edits.placeAudio(SONG, 30, 4, false);
		expect(s.mixer.duration).toBe(10);
		expect(s.lengthHistory.canUndo).toBe(false);
		expect(spans(audio(s)[0])).toEqual([[4, 10, SONG]]);
	});

	test("a start past the end still leaves a clip to hold", () => {
		const s = setup();
		s.edits.placeAudio(SONG, 30, 50, false);
		expect(audio(s)[0].clips[0].start).toBe(10 - MIN_CLIP_LENGTH);
	});

	test("a driving lane goes first, any other last", () => {
		const s = setup({ audio: [createAudioLane("Audio 1")] });
		s.edits.placeAudio(SONG, 5, 0, true);
		s.edits.placeAudio(SONG, 5, 0, false);
		expect(audio(s).map((l) => l.name)).toEqual([
			"Audio 2",
			"Audio 1",
			"Audio 3",
		]);
		expect(s.mixer.duration).toBe(10);
	});

	test("stops at the lane cap and says so", () => {
		const s = setup({ audio: fullLanes() });
		s.edits.placeAudio(SONG, 5, 0, false);
		expect(audio(s)).toHaveLength(MAX_AUDIO_LANES);
		expect(s.media.history.canUndo).toBe(false);
		expect(lastToast()).toContain("audio lanes is the limit");
	});
});

describe("dropTrack", () => {
	function withClips() {
		const lane = createAudioLane("Audio 1");
		lane.clips = [
			createAudioClip(0, 4, "track:other"),
			createAudioClip(5, 8, "track:other"),
		];
		return setup({ audio: [lane], hasSong: true });
	}

	test("on clips, swaps their sound", async () => {
		const s = withClips();
		const [a] = audio(s)[0].clips;
		await s.edits.dropTrack("song", { clipIds: [a.id] });
		expect(audio(s)[0].clips.map((c) => c.sourceId)).toEqual([
			SONG,
			"track:other",
		]);
		expect(s.media.history.canUndo).toBe(true);
	});

	test("on clips already playing it, records nothing", async () => {
		const s = withClips();
		const ids = audio(s)[0].clips.map((c) => c.id);
		await s.edits.dropTrack("other", { clipIds: ids });
		expect(s.media.history.canUndo).toBe(false);
	});

	test("on empty space, adds a clip the song's length there", async () => {
		const s = withClips();
		const laneId = audio(s)[0].id;
		await s.edits.dropTrack("short", { laneId, time: 8.5 });
		expect(spans(audio(s)[0]).at(-1)).toEqual([8.5, 10, "track:short"]);
		expect(s.selected).toEqual([audio(s)[0].clips.at(-1)!.id]);
	});

	test("a song that won't decode adds nothing", async () => {
		const s = withClips();
		await s.edits.dropTrack("broken", { laneId: audio(s)[0].id, time: 0 });
		expect(s.media.history.canUndo).toBe(false);
		expect(lastToast()).toContain("could be decoded");
	});

	test("the first song into a project without one becomes it", async () => {
		const lane = createAudioLane("Audio 1");
		const s = setup({ audio: [lane] });
		await s.edits.dropTrack("short", { laneId: lane.id, time: 0 });
		expect(s.loaded).toEqual(["short"]);
		const t = withClips();
		await t.edits.dropTrack("short", { laneId: audio(t)[0].id, time: 8.5 });
		expect(t.loaded).toEqual([]);
	});
});

describe("addEmptyAudioLane", () => {
	test("goes under the lane last pressed, or last", () => {
		const s = setup({
			audio: [createAudioLane("Audio 1"), createAudioLane("Audio 2")],
		});
		s.edits.addEmptyAudioLane();
		s.setActive(audio(s)[0].id);
		s.edits.addEmptyAudioLane();
		expect(audio(s).map((l) => l.name)).toEqual([
			"Audio 1",
			"Audio 4",
			"Audio 2",
			"Audio 3",
		]);
	});

	test("does nothing at the cap", () => {
		const s = setup({ audio: fullLanes() });
		s.edits.addEmptyAudioLane();
		expect(s.media.history.canUndo).toBe(false);
	});
});

describe("removeAudioClipsOf", () => {
	test("takes out every clip of the sound, and records nothing without one", () => {
		const lane = createAudioLane("Audio 1");
		lane.clips = [createAudioClip(0, 4, SONG), createAudioClip(5, 8, "x")];
		const s = setup({ audio: [lane] });
		s.edits.removeAudioClipsOf("track:none");
		expect(s.media.history.canUndo).toBe(false);
		s.edits.removeAudioClipsOf(SONG);
		expect(spans(audio(s)[0])).toEqual([[5, 8, "x"]]);
	});
});

describe("detachClipsAudio", () => {
	test("moves a video clip's sound onto a lane of its own", () => {
		const s = setup();
		const [clip] = s.videoClips;
		s.edits.detachClipsAudio([clip.id]);
		const [lane] = audio(s);
		expect(lane.clips[0]).toMatchObject({
			start: 2,
			end: 6,
			sourceId: "vid",
			sourceStart: 1,
			gain: 0.5,
			fadeInSec: 0.25,
		});
		expect(s.media.timeline.lanes[1].clips[0].audioDetached).toBe(true);
	});

	test("uses a free lane with room, never a driving one", () => {
		const drives = createAudioLane("Song", true);
		const busy = createAudioLane("Busy");
		busy.clips = [createAudioClip(3, 4, "x")];
		const free = createAudioLane("Free");
		free.clips = [createAudioClip(0, 2, "x")];
		const s = setup({ audio: [drives, busy, free] });
		s.edits.detachClipsAudio([s.videoClips[0].id]);
		expect(audio(s).map((l) => l.clips.length)).toEqual([0, 1, 2]);
	});

	test("skips media without sound and a clip already detached", () => {
		const s = setup();
		s.edits.detachClipsAudio([s.videoClips[1].id]);
		expect(s.media.history.canUndo).toBe(false);
		s.edits.detachClipsAudio([s.videoClips[0].id]);
		s.edits.detachClipsAudio([s.videoClips[0].id]);
		expect(audio(s)[0].clips).toHaveLength(1);
	});

	test("reattaching gives the sound back and drops the lane it leaves empty", () => {
		const s = setup();
		const [clip] = s.videoClips;
		s.edits.detachClipsAudio([clip.id]);
		s.edits.reattachClipsAudio([clip.id]);
		expect(audio(s)).toEqual([]);
		expect(s.media.timeline.lanes[1].clips[0].audioDetached).toBeUndefined();
		s.media.timeline = s.media.history.undo(s.media.timeline)!;
		expect(audio(s)[0].clips).toHaveLength(1);
	});
});

describe("placeMicTake", () => {
	const take = (laneId: string, start: number, length: number) => ({
		laneId,
		file: new File(["take"], "take.webm", { type: "audio/webm" }),
		start,
		length,
	});

	test("covers what was on its lane from where it began", async () => {
		const lane = createAudioLane("Audio 1");
		lane.clips = [createAudioClip(0, 8, "track:other")];
		const s = setup({ audio: [lane] });
		await s.edits.placeMicTake(take(lane.id, 3, 2));
		const clips = audio(s)[0].clips;
		expect(clips.map((c) => [c.start, c.end])).toEqual([
			[0, 3],
			[3, 5],
			[5, 8],
		]);
		expect(clips[1].sourceId?.startsWith("track:")).toBe(true);
		expect(s.selected).toEqual([clips[1].id]);
	});

	test("a take whose lane is gone gets a new one", async () => {
		const s = setup();
		await s.edits.placeMicTake(take("gone", 1, 2));
		expect(spans(audio(s)[0]).map(([a, b]) => [a, b])).toEqual([[1, 3]]);
	});

	test("a take that starts at the very end adds nothing", async () => {
		const lane = createAudioLane("Audio 1");
		const s = setup({ audio: [lane] });
		await s.edits.placeMicTake(take(lane.id, 10, 2));
		expect(s.media.history.canUndo).toBe(false);
	});
});
