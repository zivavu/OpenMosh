import "fake-indexeddb/auto";
import { beforeEach, expect, test } from "bun:test";

const store = await import("./sequence-media-store");
const { SequenceSourceRegistry } = await import("./sequence-sources.svelte");

const image = (name: string, lastModified: number) =>
	new File([name], name, { type: "image/png", lastModified });

beforeEach(() => store.clearAllSequenceStores());

test("a restore brings back only the media asked for, in the order asked", async () => {
	const files = [image("a.png", 1), image("b.png", 2), image("c.png", 3)];
	await store.putSequenceMedia(
		files.map((file) => ({ id: store.stableSourceId(file), file })),
	);
	const added: string[] = [];
	const registry = new SequenceSourceRegistry(
		undefined,
		undefined,
		undefined,
		(sources) => added.push(...sources.map((s) => s.name)),
	);
	await registry.restore([files[2], files[0]].map(store.stableSourceId));
	expect(added).toEqual(["c.png", "a.png"]);
	registry.dispose();
});
