import { describe, expect, test } from "bun:test";
import type { CutList } from "../media/cut-list";
import {
	createMediaClip,
	createMediaLane,
	EMPTY_MEDIA_TIMELINE,
	type MediaTimeline,
} from "../media/types";
import {
	createSourceEdit,
	isIdleSourceEdit,
	type SourceEdit,
} from "../media/source-edit";
import { ChainTimelineState } from "./chain-timeline-state.svelte";
import type { MoshOptions } from "./mosh";
import { createPoolEdits } from "./pool-edits";
import type {
	SequenceSource,
	SequenceSourceRegistry,
} from "./sequence-sources.svelte";
import { stableSourceId } from "./sequence-media-store";
import { mediaTimelineOps } from "./timeline-ops";

type FakeSource = Pick<SequenceSource, "id" | "file" | "cutList">;

/** The registry's pool and edit rules, with no decoding or storage. */
class FakeRegistry {
	sources: FakeSource[] = [];
	edits: Record<string, SourceEdit> = {};
	onAdded: (added: FakeSource[]) => void = () => {};

	get(id: string | null | undefined) {
		return this.sources.find((s) => s.id === id);
	}
	async add(files: File[]) {
		const added = files
			.map((file) => ({ id: stableSourceId(file), file }))
			.filter((s) => !this.get(s.id));
		this.sources = [...this.sources, ...added];
		this.onAdded(added);
		return added;
	}
	remove(id: string) {
		this.sources = this.sources.filter((s) => s.id !== id);
		delete this.edits[id];
	}
	reorder(from: number, to: number) {
		const list = [...this.sources];
		const [moved] = list.splice(from, 1);
		list.splice(to, 0, moved);
		this.sources = list;
	}
	clear() {
		for (const s of [...this.sources]) this.remove(s.id);
	}
	setEdit(id: string, edit: SourceEdit) {
		if (isIdleSourceEdit(edit)) delete this.edits[id];
		else this.edits[id] = edit;
	}
}

const file = (name: string) => new File([name], name, { lastModified: 1 });
const cropped = (): SourceEdit => ({
	...createSourceEdit(),
	crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 },
});

function setup(names = ["a.png", "b.png", "c.png"]) {
	const registry = new FakeRegistry();
	const files = names.map(file);
	registry.sources = files.map((f) => ({ id: stableSourceId(f), file: f }));
	const [a, b, c] = registry.sources.map((s) => s.id);
	const lane = createMediaLane("Media 1", a);
	lane.clips = [createMediaClip(0, 4), createMediaClip(4, 8, 0, b)];
	const media = new ChainTimelineState(
		{ ...EMPTY_MEDIA_TIMELINE, lanes: [lane] } as MediaTimeline,
		mediaTimelineOps(() => false),
		{ moshOptions: () => ({}) as MoshOptions, rollAlive: (r) => r() },
	);
	let slideOnly = new Set<string>();
	const pool = createPoolEdits({
		registry: () => registry as unknown as SequenceSourceRegistry,
		media: () => media,
		slideOnlyIds: () => slideOnly,
	});
	registry.onAdded = (added) =>
		pool.keepAddsThroughPoolUndo(added as SequenceSource[]);
	return {
		registry,
		media,
		pool,
		ids: { a, b, c },
		setSlideOnly: (ids: string[]) => (slideOnly = new Set(ids)),
	};
}

type Setup = ReturnType<typeof setup>;
const poolIds = (s: Setup) => s.registry.sources.map((x) => x.id);
const laneSource = (s: Setup) => s.media.timeline.lanes[0].sourceId;
const clipSources = (s: Setup) =>
	s.media.timeline.lanes[0].clips.map((c) => c.sourceId);

/** Ctrl+Z as the editor routes it: the pool and the lanes go back together. */
async function undo(s: Setup) {
	s.media.timeline = s.media.history.undo(s.media.timeline)!;
	await s.pool.setPool(s.pool.poolHistory.undo(s.pool.poolNow())!);
}

async function redo(s: Setup) {
	s.media.timeline = s.media.history.redo(s.media.timeline)!;
	await s.pool.setPool(s.pool.poolHistory.redo(s.pool.poolNow())!);
}

describe("removeSequenceSource", () => {
	test("takes the media out and lets go of it on the lanes", () => {
		const s = setup();
		s.pool.removeSequenceSource(s.ids.b);
		expect(poolIds(s)).toEqual([s.ids.a, s.ids.c]);
		expect(clipSources(s)).toEqual([undefined, undefined]);
		s.pool.removeSequenceSource(s.ids.a);
		expect(laneSource(s)).toBeNull();
	});

	test("records the pool and the lanes as one step", () => {
		const s = setup();
		s.pool.removeSequenceSource(s.ids.b);
		expect(s.pool.poolHistory.undoSeq).toBe(s.media.history.undoSeq);
	});

	test("does nothing for media that isn't in the pool", () => {
		const s = setup();
		s.pool.removeSequenceSource("src:gone");
		expect(s.pool.poolHistory.canUndo).toBe(false);
		expect(s.media.history.canUndo).toBe(false);
	});

	test("undo brings the file back in its place, with its clips and edit", async () => {
		const s = setup();
		s.registry.setEdit(s.ids.b, cropped());
		s.pool.removeSequenceSource(s.ids.b);
		await undo(s);
		expect(poolIds(s)).toEqual([s.ids.a, s.ids.b, s.ids.c]);
		expect(clipSources(s)).toEqual([undefined, s.ids.b]);
		expect(s.registry.edits[s.ids.b].crop.w).toBe(0.5);
	});

	test("redo after undo takes it out again", async () => {
		const s = setup();
		s.pool.removeSequenceSource(s.ids.b);
		await undo(s);
		await redo(s);
		expect(poolIds(s)).toEqual([s.ids.a, s.ids.c]);
		expect(clipSources(s)).toEqual([undefined, undefined]);
	});
});

describe("keepAddsThroughPoolUndo", () => {
	test("undoing an older removal keeps media added since", async () => {
		const s = setup();
		s.pool.removeSequenceSource(s.ids.a);
		const [added] = await s.registry.add([file("d.png")]);
		await undo(s);
		expect(poolIds(s)).toContain(added.id);
		expect(poolIds(s)).toContain(s.ids.a);
	});

	test("media an undo brings back isn't kept through the redo", async () => {
		const s = setup();
		s.pool.removeSequenceSource(s.ids.a);
		await undo(s);
		await redo(s);
		expect(poolIds(s)).not.toContain(s.ids.a);
	});

	test("an add the stack already holds isn't doubled", async () => {
		const s = setup();
		s.pool.removeSequenceSource(s.ids.a);
		s.pool.keepAddsThroughPoolUndo([s.registry.get(s.ids.b) as SequenceSource]);
		const stored = s.pool.poolHistory.previous!.map((e) => e.id);
		expect(stored).toEqual([s.ids.a, s.ids.b, s.ids.c]);
	});
});

describe("setPool", () => {
	test("puts back an edit on its own, for a crop's undo", async () => {
		const s = setup();
		s.registry.setEdit(s.ids.a, cropped());
		await s.pool.setPool(
			s.registry.sources.map((x) => ({ id: x.id, file: x.file })),
		);
		expect(s.registry.edits[s.ids.a]).toBeUndefined();
		await s.pool.setPool(
			s.registry.sources.map((x) => ({
				id: x.id,
				file: x.file,
				edit: x.id === s.ids.a ? cropped() : undefined,
			})),
		);
		expect(s.registry.edits[s.ids.a].crop.w).toBe(0.5);
	});
});

describe("clearPool", () => {
	test("is false with nothing to clear", () => {
		const s = setup([]);
		expect(s.pool.clearPool()).toBe(false);
		expect(s.pool.poolHistory.canUndo).toBe(false);
	});

	test("empties the pool and the lanes, undoably", async () => {
		const s = setup();
		expect(s.pool.clearPool()).toBe(true);
		expect(poolIds(s)).toEqual([]);
		expect(laneSource(s)).toBeNull();
		await undo(s);
		expect(poolIds(s)).toEqual([s.ids.a, s.ids.b, s.ids.c]);
		expect(laneSource(s)).toBe(s.ids.a);
	});
});

describe("dropFromPool", () => {
	const cuts = (slides: string[]) => ({ slides }) as unknown as CutList;

	test("a slideshow takes the slides only it played", () => {
		const s = setup(["a.png", "b.png", "c.png", "show.openmosh-cuts"]);
		const show = s.registry.sources[3];
		show.cutList = cuts([s.ids.b, s.ids.c]);
		s.setSlideOnly([s.ids.c]);
		s.pool.dropFromPool(show.id);
		expect(poolIds(s)).toEqual([s.ids.a, s.ids.b]);
	});

	test("keeps a slide that's on a lane or in another slideshow", () => {
		const s = setup(["a.png", "b.png", "c.png", "one.cuts", "two.cuts"]);
		const [, , , one, two] = s.registry.sources;
		one.cutList = cuts([s.ids.b, s.ids.c]);
		two.cutList = cuts([s.ids.c]);
		s.setSlideOnly([s.ids.b, s.ids.c]);
		s.pool.dropFromPool(one.id);
		expect(poolIds(s)).toEqual([s.ids.a, s.ids.b, s.ids.c, two.id]);
	});
});
