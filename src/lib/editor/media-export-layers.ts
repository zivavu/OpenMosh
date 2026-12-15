import type { GlRenderer } from "../gl/renderer";
import type { Mesh } from "../mesh/mesh";
import { readGenerated } from "../generators";
import { isLiveSpec, type LiveSpec } from "../generators/live";
import { mediaLayerSides, type ResolvedMediaLayer } from "../media";
import { shownAs, throughCuts } from "../media/cut-list";
import { SlideVideoSampler } from "../slideshow/video-sampler";
import type { SequenceSource } from "./sequence-sources.svelte";

/** Export-side twin of `MediaLayerDriver`, but every upload is awaited. */
export interface MediaExportLayers {
	/** Upload every layer in this frame's set. */
	advance(layers: ResolvedMediaLayer[]): Promise<void>;
	dispose(): void;
}

export async function createMediaExportLayers(
	sources: SequenceSource[],
	/** Every source a lane's clips can call for, keyed by lane id. */
	laneSources: Map<string, string[]>,
	renderer: GlRenderer,
	/** The output's longer side: a bounce holds a chunk of frames at once, and frames
	 * bigger than the output only cost memory. */
	reverseMaxSide = Infinity,
	/** Optional lookup for already-parsed 3D meshes, avoiding a second parse on export. */
	meshOf?: (id: string) => Mesh | undefined,
): Promise<MediaExportLayers> {
	const byId = new Map(sources.map((s) => [s.id, s]));

	const slidesOf = (id: string): string[] => {
		const list = byId.get(id)?.cutList;
		if (!list) return [id];
		return list.slides.filter((s) => byId.get(s)?.kind !== "video");
	};

	const images = new Map<string, HTMLImageElement>();
	const meshes = new Map<string, Mesh>();
	const lives = new Map<string, LiveSpec>();
	/** One decoder per (lane, video source); a sampler decodes from its own position. */
	const samplers = new Map<string, SlideVideoSampler>();
	/** Source whose frame is on each lane's texture, keyed by lane. */
	const uploaded = new Map<string, string>();

	// Deduplicate concurrent loads of the same image/model/live-spec across lanes.
	const imageLoads = new Map<string, Promise<void>>();
	const meshLoads = new Map<string, Promise<void>>();
	const liveLoads = new Map<string, Promise<void>>();

	const ensureImage = (src: SequenceSource) => {
		if (images.has(src.id)) return Promise.resolve();
		let p = imageLoads.get(src.id);
		if (!p) {
			p = decodeImage(src.objectUrl).then((img) => {
				if (img) images.set(src.id, img);
			});
			imageLoads.set(src.id, p);
		}
		return p;
	};

	const ensureMesh = (src: SequenceSource) => {
		if (meshes.has(src.id)) return Promise.resolve();
		const cached = meshOf?.(src.id);
		if (cached) {
			meshes.set(src.id, cached);
			return Promise.resolve();
		}
		let p = meshLoads.get(src.id);
		if (!p) {
			p = import("../mesh")
				.then(({ parseMesh }) => parseMesh(src.file))
				.then((mesh) => {
					if (mesh) meshes.set(src.id, mesh);
				});
			meshLoads.set(src.id, p);
		}
		return p;
	};

	const ensureLive = (src: SequenceSource) => {
		if (lives.has(src.id)) return Promise.resolve();
		if (src.live) {
			lives.set(src.id, src.live);
			return Promise.resolve();
		}
		let p = liveLoads.get(src.id);
		if (!p) {
			p = readGenerated(src.file).then((info) => {
				if (info && isLiveSpec(info.spec)) lives.set(src.id, info.spec);
			});
			liveLoads.set(src.id, p);
		}
		return p;
	};

	// Opened up front: creating a decoder mid-export would stall the frame it happens on.
	// A cut list opens its slides; its video slides open on their first cut.
	await Promise.all(
		[...laneSources].flatMap(([laneId, sourceIds]) =>
			sourceIds.flatMap(slidesOf).map(async (sourceId) => {
				const src = byId.get(sourceId);
				if (!src) return;
				if (src.kind === "video") {
					const key = samplerKey(laneId, src.id);
					if (samplers.has(key)) return;
					const sampler = await SlideVideoSampler.create(src.file, {
						reverseMaxSide,
					});
					if (sampler) samplers.set(key, sampler);
					return;
				}
				if (src.kind === "model") {
					await ensureMesh(src);
					return;
				}
				// Read here too: the pool fills `live` in a beat after adding. The picture
				// is still decoded, for a cut list showing it as a slide.
				if (sourceIds.includes(src.id)) await ensureLive(src);
				await ensureImage(src);
			}),
		),
	);

	/** A blend's second texture opens its decoders on first use. */
	const samplerFor = async (key: string, file: File, sourceId: string) => {
		const id = samplerKey(key, sourceId);
		if (!samplers.has(id)) {
			const sampler = await SlideVideoSampler.create(file, { reverseMaxSide });
			if (sampler) samplers.set(id, sampler);
		}
		return samplers.get(id);
	};

	return {
		advance(layers) {
			let pending: Promise<void>[] | null = null;
			for (const layer of mediaLayerSides(layers)) {
				const { src, sourceTime, bounce, frame } = throughCuts(
					byId.get(layer.sourceId),
					layer.sourceTime,
					layer.bounce,
					(id) => byId.get(id),
					layer.slideFrame,
				);
				if (!src) continue;

				if (src.kind === "model") {
					if (
						uploaded.get(layer.key) === src.id &&
						renderer.hasLayerTexture(layer.key)
					) {
						continue;
					}
					const mesh = meshes.get(src.id);
					if (!mesh) continue;
					renderer.updateLayerModel(layer.key, src.id, mesh);
					uploaded.set(layer.key, src.id);
					continue;
				}

				const live = lives.get(src.id);
				if (live && src.id === layer.sourceId) {
					renderer.updateLayerGenerator(layer.key, live);
					uploaded.set(layer.key, src.id);
					continue;
				}

				if (src.kind === "image") {
					// Same as the preview driver: the renderer collects a lane's texture when it stops resolving.
					const wanted = shownAs(src.id, frame);
					if (
						uploaded.get(layer.key) === wanted &&
						renderer.hasLayerTexture(layer.key)
					) {
						continue;
					}
					const img = images.get(src.id);
					if (!img) continue;
					renderer.updateLayerImage(layer.key, img, frame);
					uploaded.set(layer.key, wanted);
					continue;
				}

				pending ??= [];
				pending.push(
					(async () => {
						const sampler = await samplerFor(layer.key, src.file, src.id);
						if (!sampler) return;
						uploaded.set(layer.key, src.id);
						const videoFrame = await sampler.at(
							sourceTime,
							true,
							false,
							bounce,
						);
						if (videoFrame) {
							renderer.updateLayerFrame(layer.key, videoFrame, frame);
							videoFrame.close();
						}
					})(),
				);
			}
			return pending ? Promise.all(pending).then(() => {}) : Promise.resolve();
		},
		dispose() {
			for (const s of samplers.values()) s.dispose();
			samplers.clear();
			images.clear();
			meshes.clear();
			uploaded.clear();
		},
	};
}

function samplerKey(laneId: string, sourceId: string): string {
	return `${laneId}|${sourceId}`;
}

function decodeImage(url: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.crossOrigin = "anonymous";
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = url;
	});
}
