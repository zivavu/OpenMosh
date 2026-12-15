import type { GlRenderer } from "../gl/renderer";
import { mediaLayerSides, type ResolvedMediaLayer } from "../media";
import {
	shownAs,
	throughCuts,
	upcomingSlides,
	type CutList,
} from "../media/cut-list";
import { SlideVideoSampler } from "../slideshow/video-sampler";
import type { SequenceSourceRegistry } from "./sequence-sources.svelte";

export interface MediaLayerDriverOptions {
	registry: SequenceSourceRegistry;
	/** Read per call: the renderer is rebuilt on WebGL context loss. */
	getRenderer: () => GlRenderer | null;
	/** Called once a late upload lands, so a paused preview can redraw. */
	onUpload?: () => void;
}

/** Uploads the frame each visible media layer wants, keyed by lane. */
export class MediaLayerDriver {
	#registry: SequenceSourceRegistry;
	#getRenderer: () => GlRenderer | null;
	#onUpload: (() => void) | undefined;

	/** Source whose frame is on each lane's texture, keyed by lane id. */
	#uploaded = new Map<string, string>();
	/** One decoder per (lane, video source), keyed by `samplerKey`. */
	#samplers = new Map<string, { sampler: SlideVideoSampler; file: File }>();
	/** Keys whose sampler is still being created, so we don't start a second. */
	#creating = new Set<string>();
	/** Sampler keys the latest frame asked for: never evicted. */
	#active = new Set<string>();
	/** Each lane's extra decoders: one per video slide of the cut list it shows. */
	#extraSamplers = new Map<string, number>();
	/** Cut-list slide key from the last prefetch so idle frames skip scanning lookahead. */
	#lastPrefetchKey = "";
	#disposed = false;

	constructor(opts: MediaLayerDriverOptions) {
		this.#registry = opts.registry;
		this.#getRenderer = opts.getRenderer;
		this.#onUpload = opts.onUpload;
	}

	advance(layers: ResolvedMediaLayer[]) {
		if (this.#disposed) return;
		const renderer = this.#getRenderer();
		const sides = mediaLayerSides(layers);
		this.#active.clear();
		const cutPrefetch: { list: CutList; sourceTime: number }[] = [];
		let prefetchKey = "";
		for (const layer of sides) {
			const shown = this.#registry.get(layer.sourceId);
			if (shown?.cutList) {
				this.#extraSamplers.set(layer.key, this.#videoSlides(shown.cutList));
			} else this.#extraSamplers.delete(layer.key);
			const { src, sourceTime, bounce, frame } = throughCuts(
				shown,
				layer.sourceTime,
				layer.bounce,
				(id) => this.#registry.get(id),
				layer.slideFrame,
			);
			if (shown?.cutList) {
				prefetchKey += `${layer.key}:${shown.id}:${src?.id ?? ""}|`;
				cutPrefetch.push({ list: shown.cutList, sourceTime: layer.sourceTime });
			}
			if (!src) {
				this.#release(layer.key);
				continue;
			}

			if (src.kind === "model") {
				// The renderer redraws a model every frame; it only needs the mesh once.
				if (
					this.#uploaded.get(layer.key) === src.id &&
					renderer?.hasLayerTexture(layer.key)
				) {
					continue;
				}
				const mesh = this.#registry.mesh(src.id);
				if (mesh && renderer) {
					renderer.updateLayerModel(layer.key, src.id, mesh);
					this.#uploaded.set(layer.key, src.id);
				}
				continue;
			}

			// A slide in a cut list stays its picture.
			if (src.live && src.id === layer.sourceId) {
				renderer?.updateLayerGenerator(layer.key, src.live);
				this.#uploaded.set(layer.key, src.id);
				continue;
			}

			if (src.kind === "image") {
				// Still media only re-uploads when the lane's source changes.
				const wanted = shownAs(src.id, frame);
				if (
					this.#uploaded.get(layer.key) === wanted &&
					renderer?.hasLayerTexture(layer.key)
				) {
					continue;
				}
				const cacheKey = shown?.cutList
					? `${wanted}|${src.objectUrl}`
					: undefined;
				if (cacheKey && renderer?.useCachedLayerImage?.(layer.key, cacheKey)) {
					this.#uploaded.set(layer.key, wanted);
					continue;
				}
				const img = this.#registry.image(src.id);
				if (img) {
					this.#getRenderer()?.updateLayerImage(
						layer.key,
						img,
						frame,
						cacheKey,
					);
					this.#uploaded.set(layer.key, wanted);
				}
				continue;
			}

			this.#active.add(samplerKey(layer.key, src.id));
			const sampler = this.#samplerFor(
				layer.key,
				src.id,
				src.proxyFile ?? src.file,
			);
			if (!sampler) continue;
			const { key } = layer;
			const wanted = shownAs(src.id, frame);
			this.#uploaded.set(key, wanted);
			// A render that skips a lane frees its texture, though its decoder still counts
			// the frame as shown.
			const lost = !renderer?.hasLayerTexture(key);
			const syncFrame =
				typeof sampler.takeSync === "function"
					? sampler.takeSync(sourceTime, lost, bounce)
					: "async";
			if (syncFrame !== "async") {
				if (syncFrame) {
					renderer?.updateLayerFrame(key, syncFrame, frame);
					syncFrame.close();
				}
				continue;
			}
			// Non-blocking: a lane whose decoder has nothing new keeps its current frame.
			void sampler.at(sourceTime, false, lost, bounce).then((videoFrame) => {
				if (!videoFrame) return;
				// A request that outlived the clip it was made for.
				if (!this.#disposed && this.#uploaded.get(key) === wanted) {
					this.#getRenderer()?.updateLayerFrame(key, videoFrame, frame);
					this.#onUpload?.();
				}
				videoFrame.close();
			});
		}
		if (prefetchKey !== this.#lastPrefetchKey) {
			this.#lastPrefetchKey = prefetchKey;
			const upcoming: string[] = [];
			for (const entry of cutPrefetch) {
				upcoming.push(
					...upcomingSlides(
						entry.list,
						entry.sourceTime,
						SLIDE_LOOKAHEAD_SECONDS,
						MAX_UPCOMING_SLIDES,
					),
				);
			}
			this.#registry.prefetchImages(upcoming);
		}
		// Lanes that stopped asking for frames drop theirs; decoders are kept for a later clip.
		for (const key of this.#uploaded.keys()) {
			if (!sides.some((l) => l.key === key)) this.#uploaded.delete(key);
		}
		for (const key of this.#extraSamplers.keys()) {
			if (!sides.some((l) => l.key === key)) this.#extraSamplers.delete(key);
		}
	}

	/** This lane's decoder for this source, opening one as needed. */
	#samplerFor(
		key: string,
		sourceId: string,
		file: File,
	): SlideVideoSampler | undefined {
		const id = samplerKey(key, sourceId);
		const held = this.#samplers.get(id);
		if (held) {
			if (held.file !== file) {
				held.sampler.dispose();
				this.#samplers.delete(id);
			} else {
				// Re-inserted so the map's iteration order is least-recently-used first.
				this.#samplers.delete(id);
				this.#samplers.set(id, held);
				return held.sampler;
			}
		}
		if (this.#creating.has(id)) return undefined;
		this.#creating.add(id);
		void SlideVideoSampler.create(file, {
			reverseMaxSide: PREVIEW_REVERSE_MAX_SIDE,
		}).then((sampler) => {
			this.#creating.delete(id);
			if (!sampler) {
				const src = this.#registry.get(sourceId);
				if (src?.proxyFile === file)
					this.#registry.proxyUnopenable(sourceId, file);
				return;
			}
			if (this.#disposed) {
				sampler.dispose();
				return;
			}
			this.#samplers.set(id, { sampler, file });
			this.#evict(key);
			// A paused canvas only redraws when told to.
			this.#onUpload?.();
		});
		return undefined;
	}

	/** A slideshow cycles through its video slides, so each keeps its decoder. */
	#videoSlides(list: CutList): number {
		const known = videoSlideCounts.get(list);
		if (known !== undefined) return known;
		const ids = new Set(list.slides);
		const pooled = this.#registry.sources.filter((s) => ids.has(s.id));
		const count = pooled.filter((s) => s.kind === "video").length;
		if (pooled.length === ids.size) videoSlideCounts.set(list, count);
		return count;
	}

	/** Retire the coldest decoders: this lane's past its cap, then any lane's past the
	 * total, which is what frees a deleted lane's. Ones the latest frame uses stay. */
	#evict(key: string) {
		const mine = [...this.#samplers.keys()].filter((k) => laneOfKey(k) === key);
		const laneCap = MAX_LANE_SAMPLERS + (this.#extraSamplers.get(key) ?? 0);
		const over = Math.max(0, mine.length - laneCap);
		for (const id of mine.slice(0, over)) {
			this.#drop(id);
		}
		let extra = 0;
		for (const n of this.#extraSamplers.values()) extra += n;
		let excess = this.#samplers.size - MAX_SAMPLERS - extra;
		for (const id of [...this.#samplers.keys()]) {
			if (excess <= 0) break;
			if (this.#active.has(id)) continue;
			this.#drop(id);
			excess--;
		}
	}

	#drop(id: string) {
		this.#samplers.get(id)?.sampler.dispose();
		this.#samplers.delete(id);
	}

	#release(key: string) {
		for (const [id, held] of this.#samplers) {
			if (laneOfKey(id) !== key) continue;
			held.sampler.dispose();
			this.#samplers.delete(id);
		}
		if (!this.#uploaded.delete(key)) return;
		this.#getRenderer()?.dropLayerTexture(key);
	}

	/** Force the next call to re-upload, e.g. after the renderer was rebuilt. */
	invalidate() {
		this.#uploaded.clear();
	}

	dispose() {
		this.#disposed = true;
		for (const { sampler } of this.#samplers.values()) sampler.dispose();
		this.#samplers.clear();
	}
}

/** Counted once a cut list's slides are pooled; the list itself never changes. */
const videoSlideCounts = new WeakMap<CutList, number>();

/** A backward pass holds a chunk of frames at once; the preview keeps them this size. */
const PREVIEW_REVERSE_MAX_SIDE = 1280;

/** How far ahead a slideshow's image slides decode, so a fast cut never waits on one. */
const SLIDE_LOOKAHEAD_SECONDS = 1.5;
const MAX_UPCOMING_SLIDES = 32;

/** How many decoders one lane may hold at once. */
const MAX_LANE_SAMPLERS = 4;

/** How many decoders every lane together may hold. */
const MAX_SAMPLERS = 12;

/** Lane ids are generated with no "|" in them, so this splits cleanly. */
function samplerKey(laneKey: string, sourceId: string): string {
	return `${laneKey}|${sourceId}`;
}

function laneOfKey(key: string): string {
	return key.slice(0, key.lastIndexOf("|"));
}
