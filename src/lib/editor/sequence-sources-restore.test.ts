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

const jpeg = () => new Blob(["thumb"], { type: "image/jpeg" });

async function stored(files: File[]) {
	await store.putSequenceMedia(
		files.map((file) => ({ id: store.stableSourceId(file), file })),
	);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// Bun can decode neither, so what lands below came from the stored probe.
test("an image probed before gets its thumbnail without a decode", async () => {
	const file = image("a.png", 1);
	const id = store.stableSourceId(file);
	await stored([file]);
	await store.putMediaProbes([
		{ id, width: 640, height: 480, duration: 0, thumb: jpeg() },
	]);
	const registry = new SequenceSourceRegistry();
	await registry.restore([id]);
	await settle();
	expect(registry.get(id)).toMatchObject({
		thumbPending: false,
		width: 640,
		height: 480,
	});
	registry.dispose();
});

test("a video probed before comes back with its size, length and filmstrip", async () => {
	const file = new File(["mp4"], "clip.mp4", {
		type: "video/mp4",
		lastModified: 1,
	});
	const id = store.stableSourceId(file);
	await stored([file]);
	await store.putMediaProbes([
		{ id, width: 320, height: 240, duration: 1, thumb: jpeg() },
	]);
	await store.putMediaProbeFilmstrip(id, [jpeg(), jpeg()]);
	const registry = new SequenceSourceRegistry();
	await registry.restore([id]);
	await settle();
	const src = registry.get(id);
	expect(src).toMatchObject({ kind: "video", width: 320, duration: 1 });
	expect(src?.thumbUrl).toBeString();
	expect(src?.filmstrip).toHaveLength(2);
	registry.dispose();
});

test("a probe goes with its media", async () => {
	const file = image("a.png", 1);
	const id = store.stableSourceId(file);
	await stored([file]);
	await store.putMediaProbes([
		{ id, width: 1, height: 1, duration: 0, thumb: jpeg() },
	]);
	await store.deleteSequenceMedia(id);
	expect((await store.getMediaProbes([id])).size).toBe(0);
});

test("a proxy that opened before is in from the start, and one the preview can't open is checked again next time", async () => {
	const file = new File(["mp4"], "big.mp4", {
		type: "video/mp4",
		lastModified: 1,
	});
	const id = store.stableSourceId(file);
	await stored([file]);
	await store.putMediaProbes([
		{ id, width: 3840, height: 2160, duration: 1, thumb: jpeg() },
	]);
	await store.putSequenceMediaProxy(file, new Blob(["proxy"]), {
		width: 1920,
		height: 1080,
	});
	const registry = new SequenceSourceRegistry();
	await registry.restore([id]);
	const src = registry.get(id)!;
	expect(src).toMatchObject({ proxyPending: false, proxyWidth: 1920 });
	expect(src.proxyFile).toBeInstanceOf(File);

	registry.proxyUnopenable(id, src.proxyFile!);
	await settle();
	expect(registry.get(id)).toMatchObject({ proxyFailed: true });
	expect(registry.get(id)?.proxyFile).toBeUndefined();
	expect(await store.getCheckedSequenceMediaProxy(file)).toBeNull();
	expect(await store.getSequenceMediaProxy(file)).not.toBeNull();
	registry.dispose();
});

test("a model drawn before gets its thumbnail back without drawing it again", async () => {
	const file = new File(["v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"], "tri.obj", {
		lastModified: 1,
	});
	const id = store.stableSourceId(file);
	await stored([file]);
	await store.putMediaProbes([
		{ id, width: 0, height: 0, duration: 0, thumb: jpeg() },
	]);
	const registry = new SequenceSourceRegistry();
	await registry.restore([id]);
	expect(registry.get(id)).toMatchObject({ kind: "model" });
	expect(registry.get(id)?.thumbUrl).toBeString();
	registry.dispose();
});
